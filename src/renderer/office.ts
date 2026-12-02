// The office, built from layout.ts two ways: buildModelOffice() with the M3 models (one clone per
// placement), and buildOffice(), the grey box of flat boxes, kept as the fallback if the models fail to load.
import * as THREE from 'three';
import type { Assets } from './assets.ts';
import { applyTint } from './assetMaterials.ts';
import { FLOOR, FLOORS, FOOTPRINTS, LOW_WALL, PLACEMENTS, WALLS, WALL_HEIGHT, WALL_T, type Placement } from './layout.ts';

const mats = new Map<string, THREE.MeshLambertMaterial>();
const mat = (color: string) => {
  let m = mats.get(color);
  if (!m) mats.set(color, (m = new THREE.MeshLambertMaterial({ color, flatShading: true })));
  return m;
};

function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

export interface DeskFx {
  lamp: THREE.MeshLambertMaterial;
  screen: THREE.MeshLambertMaterial;
}

export interface Office {
  root: THREE.Group;
  /** Invisible box around the diorama: the widget captures the mouse only over it. */
  hitBox: THREE.Mesh;
  desks: DeskFx[];
  bell: THREE.Object3D;
  /** Model office only: glass panes (hidden in widget mode, where alpha would show the desktop). */
  glass?: THREE.Object3D;
  door?: THREE.Object3D;
  elevatorDoors?: [THREE.Object3D, THREE.Object3D];
  clockHands?: { hour: THREE.Object3D; minute: THREE.Object3D };
}

function hitBox() {
  const W = FLOOR.maxX - FLOOR.minX, D = FLOOR.maxZ - FLOOR.minZ;
  const box = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, WALL_HEIGHT + 0.6, D + 0.4), new THREE.MeshBasicMaterial());
  box.position.set((FLOOR.minX + FLOOR.maxX) / 2, (WALL_HEIGHT + 0.6) / 2 - 0.2, (FLOOR.minZ + FLOOR.maxZ) / 2);
  box.visible = false;
  return box;
}

/** Give one mesh under root its own copy of the material named matName; returns it. */
function ownMaterial(root: THREE.Object3D, matName: string): THREE.MeshLambertMaterial | undefined {
  let found: THREE.MeshLambertMaterial | undefined;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (found || !mesh.isMesh || Array.isArray(mesh.material) || mesh.material.name !== matName) return;
    found = mesh.material.clone() as THREE.MeshLambertMaterial;
    mesh.material = found;
  });
  return found;
}

export function buildModelOffice(assets: Assets): Office {
  const root = new THREE.Group();
  const shell = assets.shell.scene.clone(true);
  root.add(shell);
  const office: Office = { root, hitBox: hitBox(), desks: [], bell: new THREE.Object3D(), glass: shell.getObjectByName('SM_OfficeShell_Glass') };
  for (const p of PLACEMENTS) {
    const src = assets.prop(p.prop);
    if (!src) continue;
    const o = src.clone(true);
    o.position.set(p.x, p.y ?? 0, p.z);
    o.rotation.y = ((p.rot ?? 0) * Math.PI) / 180;
    if (p.tint) applyTint(o, p.tint);
    const [kind, n] = p.tag?.split(':') ?? [];
    const id = Number(n);
    if (kind === 'lamp' || kind === 'screen') {
      const fx = (office.desks[id] ??= { lamp: new THREE.MeshLambertMaterial(), screen: new THREE.MeshLambertMaterial() });
      const m = ownMaterial(o, kind === 'lamp' ? 'M_LampHead' : 'M_Screen');
      if (m) fx[kind] = m;
    }
    if (p.tag === 'bell') office.bell = o;
    if (p.tag === 'door') office.door = o;
    if (p.prop === 'SM_Elevator') {
      const l = o.getObjectByName('SM_Elevator_DoorL'), r = o.getObjectByName('SM_Elevator_DoorR');
      if (l && r) office.elevatorDoors = [l, r];
    }
    if (p.prop === 'SM_WallClock') {
      const hour = o.getObjectByName('SM_WallClock_HourHand'), minute = o.getObjectByName('SM_WallClock_MinuteHand');
      if (hour && minute) office.clockHands = { hour, minute };
    }
    root.add(o);
  }
  root.add(office.hitBox);
  return office;
}

/** One placement as a box group in its local frame (special shapes for desks, monitors, lamps). */
function prop(p: Placement, desks: DeskFx[]): THREE.Group {
  const f = FOOTPRINTS[p.prop];
  const g = new THREE.Group();
  g.position.set(p.x, p.y ?? 0, p.z);
  g.rotation.y = ((p.rot ?? 0) * Math.PI) / 180;
  if (!f) return g;
  const id = p.tag?.includes(':') ? Number(p.tag.split(':')[1]) : -1;
  const fx = (i: number) => (desks[i] ??= { lamp: new THREE.MeshLambertMaterial({ color: '#555b63' }), screen: new THREE.MeshLambertMaterial({ color: '#1b2026' }) });
  const m = mat(p.tint ?? f.colour);

  switch (p.prop) {
    case 'SM_Desk':
    case 'SM_CubicleDesk':
      g.add(box(f.w, 0.05, f.d, m, 0, f.h - 0.05, 0));
      g.add(box(0.4, f.h - 0.05, f.d * 0.9, mat('#8d949c'), -f.w / 2 + 0.22, 0, 0));
      break;
    case 'SM_OfficeChair':
      g.add(box(0.42, 0.06, 0.42, m, 0, 0.42, 0));
      g.add(box(0.42, 0.38, 0.06, m, 0, 0.48, -0.2));
      g.add(box(0.06, 0.42, 0.06, mat('#454b55'), 0, 0, 0));
      break;
    case 'SM_DeskMonitor': {
      g.add(box(0.06, 0.07, 0.06, m, 0, 0, 0));
      g.add(box(f.w, 0.3, 0.05, m, 0, 0.07, 0));
      const screen = p.tag?.startsWith('screen:') ? fx(id).screen : mat('#1b2026');
      const sm = new THREE.Mesh(new THREE.PlaneGeometry(f.w - 0.06, 0.24), screen);
      sm.position.set(0, 0.22, 0.027); // screen on local +z, facing the seat
      g.add(sm);
      break;
    }
    case 'SM_DeskLamp': {
      g.add(box(0.03, 0.32, 0.03, m, 0, 0, 0));
      const lamp = p.tag?.startsWith('lamp:') ? fx(id).lamp : mat('#555b63');
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), lamp);
      head.position.y = 0.36;
      g.add(head);
      break;
    }
    case 'SM_ServiceBell': {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), m);
      g.add(dome);
      break;
    }
    case 'SM_RoundTable': {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(f.w / 2, f.w / 2, 0.04, 12), m);
      top.position.y = f.h - 0.02;
      g.add(top, box(0.08, f.h, 0.08, mat('#8d949c'), 0, 0, 0));
      break;
    }
    case 'SM_Plant': {
      const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.33, 0), m);
      leaves.position.y = 0.75;
      g.add(leaves, box(0.32, 0.38, 0.32, mat('#8e877a'), 0, 0, 0));
      break;
    }
    default: {
      const y = f.centred ? -f.h / 2 : 0;
      g.add(box(f.w, f.h, f.d, m, f.ox ?? 0, y, f.oz ?? 0));
    }
  }
  return g;
}

export function buildOffice(): Office {
  const root = new THREE.Group();

  // Floors on a darker slab, so the diorama reads as a cut-away.
  for (const f of FLOORS) {
    const w = f.x1 - f.x0, d = f.z1 - f.z0;
    const x = (f.x0 + f.x1) / 2, z = (f.z0 + f.z1) / 2;
    if (!f.overlay) root.add(box(w + 0.3, 0.15, d + 0.3, mat('#5f584e'), x, -0.17, z));
    root.add(box(w, 0.02, d, mat(f.colour), x, f.overlay ? -0.005 : -0.02, z));
  }

  // Walls; glass-topped ones get a thin frame rail at door height instead of a pane
  // (alpha would let the desktop show through the transparent widget window).
  for (const w of WALLS) {
    const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
    const alongX = Math.abs(w.x1 - w.x0) > Math.abs(w.z1 - w.z0);
    const sx = alongX ? len : WALL_T, sz = alongX ? WALL_T : len;
    const x = (w.x0 + w.x1) / 2, z = (w.z0 + w.z1) / 2;
    root.add(box(sx, w.h, sz, mat(w.h < WALL_HEIGHT - 0.5 && !w.y0 ? '#d9d3c6' : '#e6e1d6'), x, w.y0 ?? 0, z));
    if (w.glass) {
      root.add(box(sx, 0.05, sz, mat('#8e877a'), x, 2.15, z));
      const post = (px: number, pz: number) => root.add(box(0.05, 2.2 - LOW_WALL, 0.05, mat('#8e877a'), px, LOW_WALL, pz));
      post(w.x0, w.z0);
      post(w.x1, w.z1);
    }
  }

  const desks: DeskFx[] = [];
  let bell: THREE.Object3D = new THREE.Object3D();
  for (const p of PLACEMENTS) {
    const g = prop(p, desks);
    if (p.tag === 'bell') bell = g;
    root.add(g);
  }

  const hit = hitBox();
  root.add(hit);
  return { root, hitBox: hit, desks, bell };
}
