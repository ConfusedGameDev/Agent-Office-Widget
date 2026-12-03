// One actor per agent. It walks (nav.ts) to where its engine state says it belongs (desk, cubicle,
// reception, water cooler, elevator) and shows the state: a Termi model with clips and screen faces
// once the assets have loaded (useModel), or a capsule with procedural motion as the fallback.
// The capsule stays as the invisible click target either way.
import * as THREE from 'three';
import type { AgentState, AgentView } from '../core/types.ts';
import type { Face } from './assetMaterials.ts';
import type { Assets } from './assets.ts';
import { Bubble } from './bubbles.ts';
import { breakSpot, cubicleSeat, deskSeat, entrySpot, overflowSpot, receptionSpot, type Point, type Spot } from './layout.ts';
import { walkPath } from './nav.ts';
import { Termi } from './termi.ts';

const WALK_SPEED = 1.4; // m/s; PRD's 0.8 m/s makes cross-office arrivals ~15 s at widget scale
const TURN_SPEED = 10;
const BODY_H = 0.95;
const SIT_DROP = 0.1; // capsule only: seated heads must clear desk height (0.74 m)
/** Standing states at a seat (dance, fist pump) step this far back from the chair. */
const STAND_BACK = 0.45;

/** How much drawing an actor needs this frame: none, a slow ambient loop, or full frame rate. */
export const Motion = { Still: 0, Ambient: 1, Active: 2 } as const;
export type Motion = (typeof Motion)[keyof typeof Motion];

interface Look {
  clip: string;
  face: Face;
  /** A standing clip: at a seat, the agent stands up beside the chair to play it. */
  stand: boolean;
  /** Slow loop: drawn at the ambient frame rate. */
  ambient?: boolean;
}

/** PRD §4 "What you see". Flourishes (FLOURISH below) play on top now and then. */
function lookFor(v: { state: AgentState; asleep: boolean; onBreak: boolean }): Look {
  if (v.asleep) return { clip: 'sit_sleep', face: 'sleeping', stand: false, ambient: true };
  if (v.onBreak && v.state !== 'leaving') return { clip: 'idle_stand', face: 'neutral', stand: true, ambient: true };
  switch (v.state) {
    case 'thinking': return { clip: 'sit_think', face: 'thinking', stand: false };
    case 'reading': return { clip: 'sit_read', face: 'reading', stand: false };
    case 'typing': return { clip: 'sit_type', face: 'typing', stand: false };
    case 'running': return { clip: 'sit_type_fast', face: 'typing', stand: false };
    case 'delegating': return { clip: 'sit_think', face: 'focused', stand: false };
    case 'error': return { clip: 'sit_think', face: 'error', stand: false };
    case 'raiseHand': return { clip: 'raise_hand_loop', face: 'question', stand: false };
    case 'escalated': return { clip: 'wave_urgent', face: 'alert', stand: true };
    case 'dancing': return { clip: 'dance_a', face: 'happy', stand: true };
    case 'fistPump': return { clip: 'fist_pump', face: 'happy', stand: true };
    case 'arriving':
    case 'leaving': return { clip: 'idle_stand', face: 'neutral', stand: true, ambient: true };
    default: return { clip: 'sit_idle', face: 'sleepy', stand: false, ambient: true }; // idle
  }
}

/**
 * One-shot idle variations (PRD §8), picked by state and pose every FLOURISH_EVERY seconds, so a
 * room of agents doing the same thing doesn't move in lockstep. Seated clips need a seated agent.
 */
const FLOURISH: Partial<Record<AgentState, { sit?: string[]; stand?: string[] }>> = {
  thinking: { sit: ['sit_head_scratch'] },
  error: { sit: ['sit_head_scratch'] },
  reading: { sit: ['sit_point', 'sit_sip_coffee'] },
  delegating: { sit: ['sit_point'] },
  typing: { sit: ['sit_sip_coffee'] },
  idle: { sit: ['sit_sip_coffee', 'sit_head_scratch'] },
};
const FLOURISH_EVERY: [number, number] = [8, 20];
const nextFlourish = () => FLOURISH_EVERY[0] + Math.random() * (FLOURISH_EVERY[1] - FLOURISH_EVERY[0]);

function homeSpot(v: AgentView, index: number): Spot {
  if (v.kind === 'session' && v.deskId !== null) return deskSeat(v.deskId);
  if (v.kind === 'subagent' && v.cubicleId !== null) return cubicleSeat(v.cubicleId);
  return overflowSpot(index);
}

/** index: this agent's slot among those sharing a place (break spots, overflow chairs); see main.ts. */
function spotFor(v: AgentView, index: number): Spot {
  if (v.state === 'leaving') return entrySpot;
  if (v.state === 'escalated') return receptionSpot;
  if (v.onBreak) return breakSpot(index);
  return homeSpot(v, index);
}

/** Standing next to a seat: a step back from the chair, same facing. */
const standAt = (s: Spot): Spot => ({ x: s.x - Math.sin(s.face) * STAND_BACK, z: s.z - Math.cos(s.face) * STAND_BACK, face: s.face, seated: false });

const angleLerp = (a: number, b: number, t: number) => {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

export class Actor {
  readonly id: string;
  readonly group = new THREE.Group();
  /** Click target (the capsule; invisible once the model is in). */
  readonly pickables: THREE.Object3D[] = [];
  private body: THREE.Mesh;
  private bodyMat: THREE.MeshLambertMaterial;
  private bubble = new Bubble();
  private scale: number;
  private kind: AgentView['kind'];
  private colour = '';
  private path: Point[] = [];
  private spot: Spot | undefined; // where it is or is heading
  private at: Spot | undefined; // where it has arrived
  private heading = 0;
  private phase = Math.random() * 10;
  private termi: Termi | undefined;
  private pose: 'sit' | 'stand' = 'stand';
  /** A sit_down / stand_up is playing: hold position until it ends. */
  private transitioning = false;
  private look: Look = lookFor({ state: 'arriving', asleep: false, onBreak: false });
  state: AgentState = 'arriving';
  asleep = false;
  onBreak = false;
  /** Set once the agent has left the snapshot and finished walking out. */
  gone = false;
  private removed = false;
  /** Seconds before this agent steps out of the elevator (arrivals queue up instead of overlapping). */
  private delay = 0;
  /** Seconds until the next idle flourish. */
  private flourishIn = nextFlourish();
  /** A one-shot asked for (nod on click, bell on reaching reception), played once the pose allows. */
  private pending: string | undefined;
  /** A one-shot is playing; the state's loop resumes when it ends. */
  private flourishing = false;
  /** Half the agents dance the other dance. */
  private altDance: boolean;

  constructor(v: AgentView) {
    this.id = v.id;
    this.kind = v.kind;
    this.altDance = [...v.id].reduce((h, c) => h + c.charCodeAt(0), 0) % 2 === 1;
    this.scale = v.kind === 'subagent' ? 0.75 : 1;
    this.bodyMat = new THREE.MeshLambertMaterial({ color: v.colour, flatShading: true });
    this.body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, BODY_H - 0.44, 3, 8), this.bodyMat);
    this.body.position.y = BODY_H / 2;
    // A dark "screen" on the front so facing direction reads.
    const face = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.04), new THREE.MeshLambertMaterial({ color: '#1d2228' }));
    face.position.set(0, 0.2, 0.2);
    this.body.add(face);
    this.group.add(this.body);
    this.bubble.sprite.position.y = BODY_H + 0.45;
    this.group.add(this.bubble.sprite);
    this.group.scale.setScalar(this.scale);
    this.pickables.push(this.body);
    this.body.userData.actorId = this.id;
    face.userData.actorId = this.id;
    this.setColour(v.colour);

    this.group.position.set(entrySpot.x, 0, entrySpot.z);
    this.heading = entrySpot.face;
  }

  /** Swap the capsule for a Termi (the capsule stays as the invisible click target). */
  useModel(assets: Assets) {
    if (this.termi) return;
    const t = new Termi(assets);
    this.termi = t;
    t.setTint(this.colour);
    t.setLight(this.kind === 'subagent');
    this.body.visible = false;
    this.body.position.y = BODY_H / 2;
    this.body.rotation.x = 0;
    this.group.add(t.root);
    this.pose = !this.path.length && this.at?.seated ? 'sit' : 'stand';
    this.transitioning = false;
    t.setFace(this.look.face);
    t.play(this.path.length ? this.walkClip() : this.clipForPose());
  }

  private walkClip() {
    return this.state === 'leaving' ? 'walk_briefcase' : 'walk';
  }

  /** Start a pending or scheduled one-shot if one fits; true while one is playing. */
  private flourish(dt: number, turning: boolean): boolean {
    if (this.flourishing) return true;
    if (turning) return false; // finish facing the desk first; a pending one-shot waits
    const t = this.termi!;
    let name = this.pending;
    if (!name && !this.asleep) {
      this.flourishIn -= dt;
      if (this.flourishIn <= 0) {
        this.flourishIn = nextFlourish();
        const pick = this.onBreak ? { stand: ['stretch'] } : FLOURISH[this.state];
        const options = (this.pose === 'sit' ? pick?.sit : !this.look.stand || this.onBreak ? pick?.stand : undefined) ?? [];
        name = options[Math.floor(Math.random() * options.length)];
      }
    }
    if (!name) return false;
    this.pending = undefined;
    const seated = name.startsWith('sit_') || name === 'nod_ack';
    if (!t.has(name) || seated !== (this.pose === 'sit')) return false;
    this.flourishing = true;
    t.play(name, () => {
      this.flourishing = false;
    });
    return true;
  }

  private setColour(colour: string) {
    if (colour === this.colour) return;
    this.colour = colour;
    this.bodyMat.color.set(colour);
    if (this.kind === 'subagent') this.bodyMat.color.lerp(new THREE.Color('#ffffff'), 0.35); // lighter casing (PRD §6)
    this.termi?.setTint(colour);
  }

  /** Apply the latest engine view. */
  update(v: AgentView, index: number) {
    if (v.state !== this.state || v.asleep !== this.asleep || v.onBreak !== this.onBreak) {
      this.flourishing = false; // the new state's clip takes over
      this.pending = v.state === 'escalated' ? 'ring_bell' : undefined; // ding at the reception desk
    }
    this.state = v.state;
    this.asleep = v.asleep;
    this.onBreak = v.onBreak;
    this.setColour(v.colour);
    this.bubble.set(v.state, v.asleep);
    this.look = lookFor(v);
    this.termi?.setFace(this.look.face);
    this.goTo(this.target(spotFor(v, index)));
  }

  private target(s: Spot) {
    return s.seated && this.look.stand ? standAt(s) : s;
  }

  /** The agent is no longer in the snapshot: walk out, then disappear. */
  remove() {
    if (this.removed) return;
    this.removed = true;
    this.state = 'leaving';
    this.look = lookFor({ state: 'leaving', asleep: false, onBreak: false });
    this.bubble.set('leaving', false);
    this.goTo(entrySpot);
  }

  /** Clicked: a quick nod (seated only; the clip is posed sitting). */
  nod() {
    if (this.pose === 'sit' && !this.path.length) this.pending = 'nod_ack';
  }

  /** Agents already present when the app starts appear in place instead of all walking in. */
  teleport(v: AgentView, index: number) {
    this.look = lookFor(v);
    const s = this.target(spotFor(v, index));
    this.group.position.set(s.x, 0, s.z);
    this.heading = s.face;
    this.spot = this.at = s;
    this.path = [];
    this.pose = s.seated ? 'sit' : 'stand';
  }

  private goTo(target: Spot) {
    if (this.spot === target || (this.spot && target.x === this.spot.x && target.z === this.spot.z)) return;
    this.path = walkPath({ x: this.group.position.x, z: this.group.position.z }, target);
    this.spot = target;
    this.at = undefined;
  }

  get walking() {
    return this.path.length > 0;
  }

  /** The look's clip if it fits the current pose, else the pose's resting clip. */
  private clipForPose() {
    const seatedClip = !this.look.stand;
    if (this.pose === 'sit') return seatedClip ? this.look.clip : 'sit_idle';
    if (seatedClip) return 'idle_stand';
    return this.look.clip === 'dance_a' && this.altDance ? 'dance_b' : this.look.clip;
  }

  private transition(clip: 'sit_down' | 'stand_up', pose: 'sit' | 'stand') {
    const t = this.termi!;
    if (!t.has(clip)) {
      this.pose = pose;
      return;
    }
    this.transitioning = true;
    t.play(clip, () => {
      this.transitioning = false;
      this.pose = pose;
    });
  }

  /** Hold this agent in the elevator for a moment (see main.ts arrival queue). */
  wait(seconds: number) {
    this.delay = seconds;
    this.group.visible = seconds <= 0;
  }

  /** Advance one frame. Returns how much redrawing the actor needs. */
  tick(dt: number, t: number): Motion {
    if (this.delay > 0) {
      this.delay -= dt;
      if (this.delay > 0) return Motion.Ambient;
      this.group.visible = true;
    }
    return this.termi ? this.tickModel(dt) : this.tickCapsule(dt, t);
  }

  /** Walk along the path; true while walking. */
  private stepPath(dt: number) {
    const p = this.group.position;
    const next = this.path[0];
    const dx = next.x - p.x;
    const dz = next.z - p.z;
    const dist = Math.hypot(dx, dz);
    const step = WALK_SPEED * dt;
    if (dist <= step) {
      p.x = next.x;
      p.z = next.z;
      this.path.shift();
      if (!this.path.length) {
        this.at = this.spot;
        if (this.spot === entrySpot && this.removed) this.gone = true;
      }
    } else {
      p.x += (dx / dist) * step;
      p.z += (dz / dist) * step;
    }
    if (dist > 1e-3) this.heading = angleLerp(this.heading, Math.atan2(dx, dz), Math.min(1, dt * TURN_SPEED));
  }

  private turnToSpot(dt: number) {
    const s = this.at;
    if (!s) return false;
    this.heading = angleLerp(this.heading, s.face, Math.min(1, dt * TURN_SPEED * 0.6));
    return Math.abs(((s.face - this.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI) > 0.01;
  }

  private tickModel(dt: number): Motion {
    const t = this.termi!;
    let motion: Motion = Motion.Active;
    if (this.transitioning) {
      // Hold still while standing up / sitting down.
    } else if (this.path.length) {
      if (this.pose === 'sit') this.transition('stand_up', 'stand');
      else {
        t.play(this.walkClip());
        this.stepPath(dt);
      }
    } else {
      const turning = this.turnToSpot(dt);
      if (this.at?.seated && this.pose === 'stand') this.transition('sit_down', 'sit');
      else if (!this.at?.seated && this.pose === 'sit') this.transition('stand_up', 'stand');
      else if (this.flourish(dt, turning)) {
        // a one-shot is playing; the loop below resumes when it ends
      } else {
        const clip = this.clipForPose();
        if (clip === 'raise_hand_loop' && !t.playing.startsWith('raise_hand')) t.play('raise_hand_start', () => t.play('raise_hand_loop'));
        else if (!(clip === 'raise_hand_loop' && t.playing === 'raise_hand_start')) t.play(clip);
        if (!turning && this.look.ambient) motion = Motion.Ambient;
        if (!turning && this.gone) motion = Motion.Still;
      }
    }
    t.update(dt);
    this.group.rotation.y = this.heading;
    this.placeBubble(this.pose === 'sit' ? 0.88 : 1.12, 0, performance.now() / 1000);
    return motion;
  }

  private placeBubble(top: number, bob: number, t: number) {
    // Attention bubbles pulse so they catch the eye.
    const big = this.bubble.big;
    const pulse = big ? 1 + Math.sin(t * 6) * 0.08 : 1;
    const size = ((big ? 0.95 : 0.5) * pulse) / this.scale;
    this.bubble.sprite.scale.set(size, size, 1);
    this.bubble.sprite.position.y = top + bob + (big ? 0.6 : 0.4) / this.scale;
  }

  private tickCapsule(dt: number, t: number): Motion {
    let bob = 0;
    let lean = 0;
    let spin = 0;
    let y = 0;
    let turning = false;
    if (this.path.length) {
      this.stepPath(dt);
      bob = Math.abs(Math.sin(t * 9 + this.phase)) * 0.06;
      lean = 0.08;
    } else {
      turning = this.turnToSpot(dt);
      if (this.at?.seated) y -= SIT_DROP;
      const w = t + this.phase;
      switch (this.asleep ? 'asleep' : this.onBreak ? 'idle' : this.state) {
        case 'raiseHand':
          bob = Math.abs(Math.sin(w * 4)) * 0.12 + SIT_DROP * 0.6;
          break;
        case 'escalated':
          lean = Math.sin(w * 8) * 0.25;
          bob = Math.abs(Math.sin(w * 8)) * 0.08;
          break;
        case 'dancing':
          spin = w * 5;
          bob = Math.abs(Math.sin(w * 6)) * 0.18 + SIT_DROP;
          break;
        case 'fistPump':
          bob = Math.abs(Math.sin(w * 7)) * 0.25 + SIT_DROP;
          break;
        case 'typing':
        case 'running':
          bob = Math.abs(Math.sin(w * (this.state === 'running' ? 22 : 14))) * 0.025;
          lean = 0.12;
          break;
        case 'reading':
          lean = 0.06 + Math.sin(w * 1.5) * 0.03;
          break;
        case 'thinking':
          lean = Math.sin(w * 1.2) * 0.06;
          break;
        case 'error':
          lean = Math.sin(w * 18) * 0.12;
          break;
        case 'asleep':
          lean = 0.35;
          break;
        default:
        // idle, arriving/leaving once arrived: hold still so an idle office costs no frames
      }
    }
    this.group.rotation.y = this.heading + spin;
    this.body.rotation.x = lean;
    this.body.position.y = BODY_H / 2 + y + bob;
    this.placeBubble(BODY_H + y, bob, t);
    const animated = !this.asleep && !this.onBreak && !['idle', 'arriving', 'leaving'].includes(this.state);
    return this.path.length > 0 || turning || animated ? Motion.Active : Motion.Still;
  }

  /** For the dev capture hook. */
  debug() {
    const p = this.group.position;
    return { id: this.id, state: this.state, x: +p.x.toFixed(2), z: +p.z.toFixed(2), path: this.path.length, pose: this.pose, transitioning: this.transitioning, clip: this.termi?.playing, model: !!this.termi };
  }

  dispose() {
    this.body.geometry.dispose();
    this.bodyMat.dispose();
    this.termi?.dispose();
  }
}
