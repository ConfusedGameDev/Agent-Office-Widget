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
import type { UsageLevel } from '../core/usage.ts';

/** The receptionist's usage icon (decided 2026-12-03): current session over 85 / 90 / 95 %. */
const USAGE_ICON: Record<UsageLevel, { emoji: string; ring: string }> = {
  warning: { emoji: '⚠️', ring: '#f2b632' },
  alert: { emoji: '🚨', ring: '#e0453a' },
  nuclear: { emoji: '☢️', ring: '#9b2fd6' },
};
const iconCache = new Map<UsageLevel, THREE.SpriteMaterial>();

function iconMaterial(level: UsageLevel) {
  let m = iconCache.get(level);
  if (m) return m;
  const { emoji, ring } = USAGE_ICON[level];
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fffdf7';
  g.beginPath();
  g.arc(64, 58, 50, 0, Math.PI * 2);
  g.moveTo(52, 104);
  g.lineTo(64, 126);
  g.lineTo(76, 104);
  g.fill();
  g.strokeStyle = ring;
  g.lineWidth = 8;
  g.beginPath();
  g.arc(64, 58, 50, 0, Math.PI * 2);
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '64px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
  g.fillText(emoji, 64, 62);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  m = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  iconCache.set(level, m);
  return m;
}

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
  private icon = new THREE.Sprite();
  private iconLevel: UsageLevel | undefined;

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
    this.icon.visible = false;
    this.icon.renderOrder = 10;
    this.icon.position.y = 1.48; // over the seated head, like an agent's attention bubble
    this.group.add(this.icon);
  }

  /** Receptionist only: the plan-usage icon over her head, or none. */
  setUsageIcon(level: UsageLevel | undefined) {
    if (level === this.iconLevel) return;
    this.iconLevel = level;
    this.icon.visible = !!level;
    if (level) this.icon.material = iconMaterial(level);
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
    if (this.iconLevel) {
      // Pulses like an attention bubble; faster as it gets worse.
      const speed = this.iconLevel === 'nuclear' ? 10 : this.iconLevel === 'alert' ? 7 : 4;
      const s = 0.95 * (1 + Math.sin(this.t * speed) * 0.08);
      this.icon.scale.set(s, s, 1);
    }
    return Motion.Ambient;
  }

  dispose() {
    this.termi?.dispose();
  }
}
