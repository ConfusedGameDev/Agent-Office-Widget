// Camera rig (PRD §3). Orbits a point over the office centre.
// Widget: default ~35° down, drag within ±25° yaw / ±10° pitch, limited zoom, eases back 2 s after the cursor leaves.
// Full mode: wide orbit, no ease-back; Tab switches to a free fly camera (WASD + Q/E, drag to look).
import * as THREE from 'three';
import type { WindowMode } from '../shared/ipc.ts';
import { FLOOR, FRAMING } from './layout.ts';

const DEG = Math.PI / 180;
const DEFAULT_PITCH = 35 * DEG;
const RETURN_DELAY_MS = 2_000;

interface Limits {
  yaw: [number, number];
  pitch: [number, number];
  zoom: [number, number];
}

const LIMITS: Record<WindowMode, Limits> = {
  widget: { yaw: [-25 * DEG, 25 * DEG], pitch: [DEFAULT_PITCH - 10 * DEG, DEFAULT_PITCH + 10 * DEG], zoom: [0.55, 1.15] },
  full: { yaw: [-Math.PI, Math.PI], pitch: [8 * DEG, 85 * DEG], zoom: [0.25, 1.6] },
};

const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));

const FLY_SPEED = 3; // m/s, ×3 with Shift
// Roomy enough for where the orbit camera can be (fly starts there), tight enough not to get lost.
const FLY_BOUNDS = { x: [FLOOR.minX - 12, FLOOR.maxX + 12] as [number, number], y: [0.4, 25] as [number, number], z: [FLOOR.minZ - 12, FLOOR.maxZ + 22] as [number, number] };
const FLY_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight']);

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(28, 1.5, 0.1, 200);
  private target = new THREE.Vector3(0, 0.4, 0.2);
  private yaw = 0;
  private pitch = DEFAULT_PITCH;
  private zoom = 1;
  private goal = { yaw: 0, pitch: DEFAULT_PITCH, zoom: 1 };
  private fitDistance = 17;
  private mode: WindowMode = 'widget';
  private returnAt = 0;
  /** Dev capture hook: a fixed camera that update() leaves alone. */
  private pinned = false;
  /** Full mode free camera. */
  private flying = false;
  private flyYaw = 0;
  private flyPitch = 0;
  private keys = new Set<string>();
  private moveDir = new THREE.Vector3();

  get fly() {
    return this.flying;
  }

  /** Tab in full mode. Fly starts where the orbit camera is, looking the same way. */
  toggleFly() {
    if (this.mode !== 'full') return;
    this.flying = !this.flying;
    this.keys.clear();
    if (this.flying) {
      const dir = this.camera.getWorldDirection(new THREE.Vector3());
      this.flyYaw = Math.atan2(-dir.x, -dir.z);
      this.flyPitch = Math.asin(clamp(dir.y, [-1, 1]));
    }
  }

  /** A key went down or up; true when the fly camera uses it. */
  key(code: string, down: boolean) {
    if (!this.flying || !FLY_KEYS.has(code)) return false;
    if (down) this.keys.add(code);
    else this.keys.delete(code);
    return true;
  }

  releaseKeys() {
    this.keys.clear();
  }

  pin(eye: number[], target: number[]) {
    this.pinned = true;
    this.camera.position.fromArray(eye);
    this.camera.lookAt(new THREE.Vector3().fromArray(target));
  }

  setMode(mode: WindowMode) {
    this.mode = mode;
    this.flying = false;
    this.keys.clear();
    this.goal = { yaw: 0, pitch: DEFAULT_PITCH, zoom: 1 };
    this.returnAt = 0;
  }

  resize(width: number, height: number) {
    if (!width || !height) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.fit();
  }

  /**
   * Frame the whole diorama from the default angle. Perspective makes the near edge look wider,
   * so project the office's corners and adjust distance and aim until they fill ~92% of the view, centred.
   */
  private fit() {
    // Only what's drawn: the floor outline and the tops of the full-height walls (layout FRAMING).
    const corners = FRAMING.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const cam = this.camera.clone();
    const target = new THREE.Vector3((FLOOR.minX + FLOOR.maxX) / 2, 0.4, (FLOOR.minZ + FLOOR.maxZ) / 2);
    let dist = 17;
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    for (let i = 0; i < 6; i++) {
      cam.position.set(target.x, target.y + dist * Math.sin(DEFAULT_PITCH), target.z + dist * Math.cos(DEFAULT_PITCH));
      cam.lookAt(target);
      cam.updateMatrixWorld();
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const c of corners) {
        const p = c.clone().project(cam);
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      const extent = Math.max((maxX - minX) / 2, (maxY - minY) / 2);
      // Shift the aim towards the centre of what's on screen, then scale distance to the wanted fill.
      right.setFromMatrixColumn(cam.matrixWorld, 0);
      up.setFromMatrixColumn(cam.matrixWorld, 1);
      const tanV = Math.tan((cam.fov * DEG) / 2);
      target.addScaledVector(right, ((minX + maxX) / 2) * dist * tanV * cam.aspect);
      target.addScaledVector(up, ((minY + maxY) / 2) * dist * tanV);
      dist *= extent / 0.97;
    }
    this.target.copy(target);
    this.fitDistance = dist;
  }

  drag(dxPx: number, dyPx: number) {
    if (this.flying) {
      this.flyYaw -= dxPx * 0.004;
      this.flyPitch = clamp(this.flyPitch - dyPx * 0.004, [-80 * DEG, 80 * DEG]);
      return;
    }
    const l = LIMITS[this.mode];
    this.goal.yaw = clamp(this.goal.yaw - dxPx * 0.006, l.yaw);
    this.goal.pitch = clamp(this.goal.pitch + dyPx * 0.006, l.pitch);
    this.returnAt = 0;
  }

  wheel(deltaY: number) {
    if (this.flying) {
      this.camera.position.addScaledVector(this.camera.getWorldDirection(this.moveDir), -deltaY * 0.004);
      this.clampFly();
      return;
    }
    this.goal.zoom = clamp(this.goal.zoom * Math.exp(deltaY * 0.0012), LIMITS[this.mode].zoom);
    this.returnAt = 0;
  }

  /** Cursor left the diorama (widget only): ease back to the default framing after a pause. */
  cursorLeft(now: number) {
    if (this.mode === 'widget' && !this.returnAt) this.returnAt = now + RETURN_DELAY_MS;
  }

  cursorEntered() {
    this.returnAt = 0;
  }

  /** Returns true while the camera is still moving (so the caller keeps rendering). */
  update(dt: number, now: number): boolean {
    if (this.pinned) return false;
    if (this.flying) return this.updateFly(dt);
    if (this.returnAt && now >= this.returnAt) {
      this.goal = { yaw: 0, pitch: DEFAULT_PITCH, zoom: 1 };
      this.returnAt = 0;
    }
    const k = 1 - Math.exp(-dt * (this.returnAt === 0 && this.mode === 'widget' ? 6 : 10));
    this.yaw += (this.goal.yaw - this.yaw) * k;
    this.pitch += (this.goal.pitch - this.pitch) * k;
    this.zoom += (this.goal.zoom - this.zoom) * k;
    const d = this.fitDistance * this.zoom;
    this.camera.position.set(
      this.target.x + d * Math.cos(this.pitch) * Math.sin(this.yaw),
      this.target.y + d * Math.sin(this.pitch),
      this.target.z + d * Math.cos(this.pitch) * Math.cos(this.yaw),
    );
    this.camera.lookAt(this.target);
    return Math.abs(this.goal.yaw - this.yaw) + Math.abs(this.goal.pitch - this.pitch) + Math.abs(this.goal.zoom - this.zoom) > 1e-4;
  }

  private clampFly() {
    const p = this.camera.position;
    p.set(clamp(p.x, FLY_BOUNDS.x), clamp(p.y, FLY_BOUNDS.y), clamp(p.z, FLY_BOUNDS.z));
  }

  private updateFly(dt: number): boolean {
    const k = this.keys;
    const fwd = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const side = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const lift = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    // Walk on the horizontal plane (like a game), Q/E straight down/up.
    const sin = Math.sin(this.flyYaw);
    const cos = Math.cos(this.flyYaw);
    this.moveDir.set(-sin * fwd + cos * side, lift, -cos * fwd - sin * side);
    if (this.moveDir.lengthSq() > 0) {
      const speed = FLY_SPEED * (k.has('ShiftLeft') || k.has('ShiftRight') ? 3 : 1);
      this.camera.position.addScaledVector(this.moveDir.normalize(), speed * dt);
      this.clampFly();
    }
    this.camera.rotation.set(this.flyPitch, this.flyYaw, 0, 'YXZ');
    return this.moveDir.lengthSq() > 0;
  }
}
