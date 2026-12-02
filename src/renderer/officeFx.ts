// Props that react to the agents (model office only): the hallway door swings when someone walks
// through, the elevator doors slide open for arrivals and departures, the bell rings while an agent
// is escalated at reception, and the wall clock shows the real time.
import * as THREE from 'three';
import { Motion, type Actor } from './actors.ts';
import type { Assets } from './assets.ts';
import { DOOR, entrySpot, receptionSpot } from './layout.ts';
import type { Office } from './office.ts';

const DOOR_CENTRE = { x: DOOR.x, z: (DOOR.z0 + DOOR.z1) / 2 };
const DOOR_RANGE = 1.3;
const ELEVATOR_RANGE = 1.6;
const ELEVATOR_OPEN = 0.5; // each leaf slides this far
const ELEVATOR_SPEED = 1.2; // m/s
const BELL_EVERY = 5; // s between rings while escalated

const near = (p: THREE.Vector3, q: { x: number; z: number }, r: number) => Math.hypot(p.x - q.x, p.z - q.z) < r;

export class OfficeFx {
  private mixer: THREE.AnimationMixer;
  private doorAction: THREE.AnimationAction | undefined;
  private bellAction: THREE.AnimationAction | undefined;
  private leafBase: number[] = [];
  private open = 0; // 0 closed .. ELEVATOR_OPEN
  private nextRing = new Map<string, number>();
  private minute = -1;

  private office: Office;
  /** Called when the bell rings (sounds). */
  private onBell: () => void;

  constructor(office: Office, assets: Assets, onBell: () => void = () => {}) {
    this.office = office;
    this.onBell = onBell;
    this.mixer = new THREE.AnimationMixer(office.root);
    const clip = (n: string) => assets.props.animations.find((c) => c.name === n);
    const action = (n: string, root?: THREE.Object3D) => {
      const c = clip(n);
      if (!c || !root) return undefined;
      const a = this.mixer.clipAction(c, root);
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = false;
      return a;
    };
    this.doorAction = action('door_open_close', office.door);
    this.bellAction = action('bell_ding', office.bell);
    this.leafBase = office.elevatorDoors?.map((d) => d.position.x) ?? [];
  }

  private running(a: THREE.AnimationAction | undefined) {
    return !!a && a.isRunning();
  }

  /** Advance one frame; returns how much redrawing the props need. */
  tick(dt: number, actors: Iterable<Actor>, nowMs: number): Motion {
    let motion: Motion = Motion.Still;
    let atDoor = false;
    let atElevator = false;
    const t = nowMs / 1000;
    for (const a of actors) {
      const p = a.group.position;
      if (a.walking && near(p, DOOR_CENTRE, DOOR_RANGE)) atDoor = true;
      if (near(p, entrySpot, ELEVATOR_RANGE) && (a.walking || a.state === 'leaving' || a.state === 'arriving')) atElevator = true;
      if (a.state === 'escalated' && !a.walking && near(p, receptionSpot, 0.3)) {
        const due = this.nextRing.get(a.id) ?? t;
        if (t >= due) {
          this.ring();
          this.nextRing.set(a.id, t + BELL_EVERY);
        }
      } else this.nextRing.delete(a.id);
    }

    if (atDoor && this.doorAction && !this.running(this.doorAction)) this.doorAction.reset().play();

    const doors = this.office.elevatorDoors;
    if (doors) {
      const goal = atElevator ? ELEVATOR_OPEN : 0;
      if (this.open !== goal) {
        const step = ELEVATOR_SPEED * dt;
        this.open = Math.abs(goal - this.open) <= step ? goal : this.open + Math.sign(goal - this.open) * step;
        doors[0].position.x = this.leafBase[0] - this.open;
        doors[1].position.x = this.leafBase[1] + this.open;
        motion = Motion.Active;
      }
    }

    if (this.running(this.doorAction) || this.running(this.bellAction)) motion = Motion.Active;
    this.mixer.update(dt);
    if (this.updateClock()) motion = Math.max(motion, Motion.Ambient) as Motion;
    return motion;
  }

  ring() {
    this.bellAction?.reset().play();
    this.onBell();
  }

  /** Wall clock: real local time, updated once a minute. True when the hands moved. */
  private updateClock() {
    const hands = this.office.clockHands;
    if (!hands) return false;
    const d = new Date();
    const m = d.getHours() * 60 + d.getMinutes();
    if (m === this.minute) return false;
    this.minute = m;
    // The face looks along +z; turning about -z is clockwise as seen from the room.
    hands.minute.rotation.z = -(d.getMinutes() / 60) * Math.PI * 2;
    hands.hour.rotation.z = -(((d.getHours() % 12) + d.getMinutes() / 60) / 12) * Math.PI * 2;
    return true;
  }
}
