// Agents as capsules (M2 stand-ins for Termi). Each actor follows its engine state:
// it walks along layout routes to where the state says it should be (desk, reception, door),
// then plays a simple procedural motion for the state. M4 swaps this for skinned clips.
import * as THREE from 'three';
import type { AgentState, AgentView } from '../core/types.ts';
import { Bubble } from './bubbles.ts';
import { cubicleSeat, deskSeat, doorSpot, receptionSpot, tableSpot, walkPath, type Point, type Spot } from './layout.ts';

const WALK_SPEED = 1.4; // m/s; PRD's 0.8 m/s makes cross-office arrivals ~15 s at widget scale
const TURN_SPEED = 10;
const BODY_H = 0.95;
const SIT_DROP = 0.1; // seated heads must clear desk height (0.74 m)

function homeSpot(v: AgentView, overflowIndex: number): Spot {
  if (v.kind === 'session' && v.deskId !== null) return deskSeat(v.deskId);
  if (v.kind === 'subagent' && v.cubicleId !== null) return cubicleSeat(v.cubicleId);
  return tableSpot(overflowIndex);
}

function spotFor(v: AgentView, overflowIndex: number): Spot {
  if (v.state === 'leaving') return doorSpot;
  if (v.state === 'escalated') return receptionSpot;
  return homeSpot(v, overflowIndex);
}

const angleLerp = (a: number, b: number, t: number) => {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

export class Actor {
  readonly id: string;
  readonly group = new THREE.Group();
  /** Click target (body + head). */
  readonly pickables: THREE.Object3D[] = [];
  private body: THREE.Mesh;
  private bodyMat: THREE.MeshLambertMaterial;
  private bubble = new Bubble();
  private scale: number;
  private path: Point[] = [];
  private spot: Spot | undefined; // where it is or is heading
  private at: Spot | undefined; // where it has arrived
  private heading = 0;
  private phase = Math.random() * 10;
  state: AgentState = 'arriving';
  asleep = false;
  /** Set once the agent has left the snapshot and finished walking out. */
  gone = false;
  private removed = false;

  constructor(v: AgentView) {
    this.id = v.id;
    this.scale = v.kind === 'subagent' ? 0.75 : 1;
    this.bodyMat = new THREE.MeshLambertMaterial({ color: v.colour, flatShading: true });
    if (v.kind === 'subagent') this.bodyMat.color.lerp(new THREE.Color('#ffffff'), 0.35); // lighter casing (PRD §6)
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

    this.group.position.set(doorSpot.x, 0, doorSpot.z);
    this.heading = Math.PI / 2;
  }

  /** Apply the latest engine view. */
  update(v: AgentView, overflowIndex: number) {
    this.state = v.state;
    this.asleep = v.asleep;
    this.bodyMat.color.set(v.colour);
    if (v.kind === 'subagent') this.bodyMat.color.lerp(new THREE.Color('#ffffff'), 0.35);
    this.bubble.set(v.state, v.asleep);
    this.goTo(spotFor(v, overflowIndex));
  }

  /** The agent is no longer in the snapshot: walk out, then disappear. */
  remove() {
    if (this.removed) return;
    this.removed = true;
    this.state = 'leaving';
    this.bubble.set('leaving', false);
    this.goTo(doorSpot);
  }

  /** Agents already present when the app starts appear in place instead of all walking in. */
  teleport(v: AgentView, overflowIndex: number) {
    const s = spotFor(v, overflowIndex);
    this.group.position.set(s.x, 0, s.z);
    this.heading = s.face;
    this.spot = this.at = s;
    this.path = [];
  }

  private goTo(target: Spot) {
    if (this.spot === target || (this.spot && target.x === this.spot.x && target.z === this.spot.z)) return;
    this.path = walkPath(this.at, target);
    this.spot = target;
    this.at = undefined;
  }

  get walking() {
    return this.path.length > 0;
  }

  /** Advance one frame. Returns true if the actor moved or animates, i.e. the scene needs redrawing. */
  tick(dt: number, t: number): boolean {
    const p = this.group.position;
    let bob = 0;
    let lean = 0;
    let spin = 0;
    let y = 0;

    if (this.path.length) {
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
          if (this.spot === doorSpot && this.removed) this.gone = true;
        }
      } else {
        p.x += (dx / dist) * step;
        p.z += (dz / dist) * step;
      }
      if (dist > 1e-3) this.heading = angleLerp(this.heading, Math.atan2(dx, dz), Math.min(1, dt * TURN_SPEED));
      bob = Math.abs(Math.sin(t * 9 + this.phase)) * 0.06;
      lean = 0.08;
    } else {
      const s = this.at;
      if (s) this.heading = angleLerp(this.heading, s.face, Math.min(1, dt * TURN_SPEED * 0.6));
      if (s?.seated) y -= SIT_DROP;
      const w = t + this.phase;
      switch (this.asleep ? 'asleep' : this.state) {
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

    // Attention bubbles pulse so they catch the eye.
    const big = this.bubble.big;
    const pulse = big ? 1 + Math.sin(t * 6) * 0.08 : 1;
    const size = (big ? 0.95 : 0.5) * pulse / this.scale;
    this.bubble.sprite.scale.set(size, size, 1);
    this.bubble.sprite.position.y = BODY_H + y + bob + (big ? 0.6 : 0.4) / this.scale;

    const turning = this.at !== undefined && Math.abs(((this.at.face - this.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI) > 0.01;
    return this.path.length > 0 || turning || this.animated;
  }

  private get animated() {
    if (this.asleep) return false;
    return !['idle', 'arriving', 'leaving'].includes(this.state);
  }

  dispose() {
    this.body.geometry.dispose();
    this.bodyMat.dispose();
  }
}
