// One Termi instance (PRD §6): a skeleton clone of SK_Termi with its own tint, its own screen face and
// an AnimationMixer. Actors (actors.ts) decide what to play; this only plays it.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { FACES, makeTintable, type Face } from './assetMaterials.ts';
import type { Assets } from './assets.ts';

/** Clips that play once and hold their last frame (the rest loop). */
const ONCE = new Set([
  'sit_down', 'stand_up', 'raise_hand_start', 'fist_pump',
  // M6 flourishes (actors.ts plays them now and then, then returns to the state's loop)
  'sit_sip_coffee', 'sit_point', 'sit_head_scratch', 'ring_bell', 'nod_ack', 'stretch',
]);
const FADE = 0.2;

/**
 * Body meshes in SK_Termi.glb that share the rig: Termi (agents) and the staff variants (PRD §6.1).
 * A variant missing from the file falls back to Termi, so code can ship before the model.
 */
export type Variant = 'Termi' | 'Receptionist' | 'Manager';
const VARIANT_MESH = /^SK_(Termi|Receptionist|Manager)$/;

export class Termi {
  readonly root: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private clips = new Map<string, THREE.AnimationClip>();
  private current: THREE.AnimationAction | undefined;
  private currentName = '';
  private tints: { value: THREE.Color }[] = [];
  private faceMaps: THREE.Texture[] = [];
  private bodyMats: THREE.MeshLambertMaterial[] = [];
  private onDone: (() => void) | undefined;
  face: Face = 'neutral';

  /** The variant actually shown (Termi if the requested one isn't in the file). */
  readonly variant: Variant;

  constructor(assets: Assets, variant: Variant = 'Termi') {
    this.root = SkeletonUtils.clone(assets.termi.scene);
    // Each variant is a node SK_<Variant> (a skinned mesh, or a group of them, glTF splits by material).
    const bodies = new Map<string, THREE.Object3D>();
    this.root.traverse((o) => {
      const m = o.name.match(VARIANT_MESH);
      if (m && !bodies.has(m[1])) bodies.set(m[1], o);
    });
    this.variant = bodies.has(variant) ? variant : 'Termi';
    for (const [name, node] of bodies) node.visible = name === this.variant;
    // Own materials: tint uniform and face offset are per agent.
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false; // skinned bounds don't follow the animation
      const own = (m: THREE.Material) => {
        const c = m.clone() as THREE.MeshLambertMaterial;
        const u = makeTintable(c);
        if (u) this.tints.push(u);
        if (u && !c.map && !c.emissiveMap) this.bodyMats.push(c); // the screen has vertex colours too: keep its glow
        for (const key of ['map', 'emissiveMap'] as const) {
          const tex = c[key];
          if (tex) {
            const t = tex.clone(); // shares the image; own offset
            t.needsUpdate = true; // a clone starts at version 0 and would never upload
            c[key] = t;
            this.faceMaps.push(t);
          }
        }
        return c;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
    });
    for (const c of assets.termi.animations) this.clips.set(c.name, c);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.mixer.addEventListener('finished', () => {
      const cb = this.onDone;
      this.onDone = undefined;
      cb?.();
    });
  }

  setTint(colour: THREE.ColorRepresentation) {
    for (const u of this.tints) u.value.set(colour);
  }

  /** Interns: lighter casing (PRD §6). */
  setLight(on: boolean) {
    for (const m of this.bodyMats) m.emissive.set(on ? '#3a3a3a' : '#000000');
  }

  setFace(face: Face) {
    if (face === this.face) return;
    this.face = face;
    const i = FACES.indexOf(face);
    for (const t of this.faceMaps) t.offset.set((i % 4) * 0.25, Math.floor(i / 4) * 0.25);
  }

  has(name: string) {
    return this.clips.has(name);
  }

  get playing() {
    return this.currentName;
  }

  /** Crossfade to a clip (no-op if it's already playing). `then` runs when a one-shot clip ends. */
  play(name: string, then?: () => void) {
    const clip = this.clips.get(name);
    if (!clip) {
      then?.();
      return;
    }
    if (name === this.currentName && !then) return;
    const next = this.mixer.clipAction(clip);
    next.reset();
    next.setLoop(ONCE.has(name) ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = true;
    next.play();
    if (this.current && this.current !== next) this.current.crossFadeTo(next, FADE, false);
    this.current = next;
    this.currentName = name;
    this.onDone = then;
  }

  /** Seconds of `name`, or 0 when the clip is missing. */
  duration(name: string) {
    return this.clips.get(name)?.duration ?? 0;
  }

  update(dt: number) {
    this.mixer.update(dt);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.dispose();
    });
    for (const t of this.faceMaps) t.dispose();
  }
}
