// Staff (PRD §6.1): the receptionist behind the counter and the manager in his office. Not agents:
// they are never in a snapshot, don't count in the badge and never walk. Each sits in its seat and
// cycles a few idle clips. Clicks are handled in main.ts (receptionist: usage card; manager: hint,
// double-click opens the Claude app).
import * as THREE from 'three';
import { Motion } from './actors.ts';
import type { Face } from './assetMaterials.ts';
import type { Assets } from './assets.ts';
import { managerSeat, receptionistSeat, type Spot } from './layout.ts';
import { Termi, type Variant } from './termi.ts';

export type StaffId = 'receptionist' | 'manager';

interface Role {
  variant: Variant;
  seat: Spot;
  /** Tint for the tintable parts (tie, trim) while the variant model doesn't exist yet. */
  tint: string;
  face: Face;
  /** Idle clips, picked at random; the first one is the most common. */
  idles: string[];
}

const ROLES: Record<StaffId, Role> = {
  // Typing at the counter, now and then on the phone (her headset).
  receptionist: { variant: 'Receptionist', seat: receptionistSeat, tint: '#b07acc', face: 'neutral', idles: ['sit_type', 'sit_idle', 'sit_phone'] },
  manager: { variant: 'Manager', seat: managerSeat, tint: '#22252b', face: 'neutral', idles: ['sit_read', 'sit_idle', 'sit_think'] },
};

const BODY_H = 0.95;
const IDLE_MIN_S = 6;
const IDLE_MAX_S = 14;

export class Staff {
  readonly id: StaffId;
  readonly group = new THREE.Group();
  /** Click target: an invisible capsule (skinned meshes don't raycast where they're drawn). */
  readonly pickables: THREE.Object3D[] = [];
  private termi: Termi | undefined;
  private role: Role;
  private nextIdle = 0;
  private t = 0;
  /** Someone is ringing the bell: look up (receptionist) instead of idling. */
  private alert = false;

  constructor(id: StaffId) {
    this.id = id;
    this.role = ROLES[id];
    const s = this.role.seat;
    this.group.position.set(s.x, 0, s.z);
    this.group.rotation.y = s.face;
    const hit = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, BODY_H - 0.5, 2, 6), new THREE.MeshBasicMaterial());
    hit.position.y = BODY_H / 2;
    hit.visible = false; // raycasts still hit invisible meshes in three.js
    hit.userData.staffId = id;
    this.group.add(hit);
    this.pickables.push(hit);
  }

  useModel(assets: Assets) {
    if (this.termi) return;
    const t = new Termi(assets, this.role.variant);
    this.termi = t;
    if (t.variant === 'Termi') t.setTint(this.role.tint); // stand-in until the variant is modelled
    t.setFace(this.role.face);
    t.play('sit_idle');
    this.group.add(t.root);
    this.nextIdle = 0;
    if (this.alert) {
      this.alert = false;
      this.setAlert(true);
    }
  }

  setFace(face: Face) {
    this.termi?.setFace(face);
  }

  /** An escalated agent is at the counter ringing the bell (PRD §6.1). Only the receptionist reacts. */
  setAlert(on: boolean) {
    if (this.id !== 'receptionist' || on === this.alert) return;
    this.alert = on;
    const t = this.termi;
    if (!t) return;
    t.setFace(on ? 'alert' : this.role.face);
    if (on && t.has('sit_look_up')) t.play('sit_look_up');
    else this.nextIdle = this.t; // back to idling now
  }

  tick(dt: number): Motion {
    const t = this.termi;
    if (!t) return Motion.Still;
    this.t += dt;
    if (!this.alert && this.t >= this.nextIdle) {
      const ok = this.role.idles.filter((c) => t.has(c));
      // Weighted towards the first clip: it's what this role mostly does.
      const pick = Math.random() < 0.6 ? ok[0] : ok[Math.floor(Math.random() * ok.length)];
      if (pick) t.play(pick);
      this.nextIdle = this.t + IDLE_MIN_S + Math.random() * (IDLE_MAX_S - IDLE_MIN_S);
    }
    t.update(dt);
    return Motion.Ambient;
  }

  dispose() {
    this.termi?.dispose();
  }
}
