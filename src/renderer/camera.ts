// Camera rig (PRD §3). Orbits a point over the office centre.
// Widget: default ~35° down, drag within ±25° yaw / ±10° pitch, limited zoom, eases back 2 s after the cursor leaves.
// Full mode: wide orbit, no ease-back.
import * as THREE from 'three';
import type { WindowMode } from '../shared/ipc.ts';
import { FLOOR, WALL_HEIGHT } from './layout.ts';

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

  setMode(mode: WindowMode) {
    this.mode = mode;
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
    // Only what's drawn: the floor slab, the back wall and the left wall (front and right are cut away).
    const m = 0.15;
    const corners: THREE.Vector3[] = [];
    for (const x of [FLOOR.minX - m, FLOOR.maxX + m]) for (const z of [FLOOR.minZ - m, FLOOR.maxZ + m]) corners.push(new THREE.Vector3(x, -0.15, z));
    corners.push(
      new THREE.Vector3(FLOOR.minX - m, WALL_HEIGHT, FLOOR.minZ - m),
      new THREE.Vector3(FLOOR.maxX + m, WALL_HEIGHT, FLOOR.minZ - m),
      new THREE.Vector3(FLOOR.minX - m, WALL_HEIGHT, FLOOR.maxZ),
    );
    const cam = this.camera.clone();
    const target = new THREE.Vector3(0, 0.4, 0);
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
    const l = LIMITS[this.mode];
    this.goal.yaw = clamp(this.goal.yaw - dxPx * 0.006, l.yaw);
    this.goal.pitch = clamp(this.goal.pitch + dyPx * 0.006, l.pitch);
    this.returnAt = 0;
  }

  wheel(deltaY: number) {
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
}
