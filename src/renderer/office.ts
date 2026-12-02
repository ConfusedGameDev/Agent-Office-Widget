// Grey-box office (M2). Flat-shaded boxes in the layout's positions; M3's Blender models replace them.
import * as THREE from 'three';
import {
  CUBICLES, CUBICLE_DESK_Z, CUBICLE_WIDTH, DESK_SIZE, DESKS, DOOR, FLOOR, RECEPTION, TABLE, WALL_HEIGHT,
} from './layout.ts';

const mat = (color: string) => new THREE.MeshLambertMaterial({ color, flatShading: true });
const M = {
  floor: mat('#b7b1a4'),
  wall: mat('#e6e1d6'),
  trim: mat('#8e877a'),
  wood: mat('#b08457'),
  metal: mat('#8d949c'),
  dark: mat('#2b2f36'),
  partition: mat('#7f93a3'),
  reception: mat('#c7ae86'),
  door: mat('#6b4f36'),
  plant: mat('#4f8a4b'),
  couch: mat('#5d6f8f'),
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
}

export function buildOffice(): Office {
  const root = new THREE.Group();
  const W = FLOOR.maxX - FLOOR.minX;
  const D = FLOOR.maxZ - FLOOR.minZ;

  // Floor slab with a darker edge so the diorama reads as a cut-away.
  root.add(box(W + 0.3, 0.15, D + 0.3, M.trim, 0, -0.17, 0));
  root.add(box(W, 0.02, D, M.floor, 0, -0.02, 0));

  // Back and left walls, with a door opening on the left wall.
  root.add(box(W + 0.15, WALL_HEIGHT, 0.15, M.wall, 0.075, 0, FLOOR.minZ - 0.075));
  const doorW = 1.0;
  const leftBack = DOOR.z - doorW / 2 - FLOOR.minZ;
  root.add(box(0.15, WALL_HEIGHT, leftBack, M.wall, FLOOR.minX - 0.075, 0, FLOOR.minZ + leftBack / 2));
  const leftFront = FLOOR.maxZ - (DOOR.z + doorW / 2);
  root.add(box(0.15, WALL_HEIGHT, leftFront, M.wall, FLOOR.minX - 0.075, 0, FLOOR.maxZ - leftFront / 2));
  root.add(box(0.15, WALL_HEIGHT - 2.1, doorW, M.wall, FLOOR.minX - 0.075, 2.1, DOOR.z));
  const door = box(0.06, 2.1, doorW, M.door, FLOOR.minX - 0.03, 0, DOOR.z);
  root.add(door);

  // Bullpen desks with monitor and lamp.
  const desks: DeskFx[] = DESKS.map((d) => {
    const g = new THREE.Group();
    g.position.set(d.x, 0, d.z);
    g.add(box(DESK_SIZE.w, 0.05, DESK_SIZE.d, M.wood, 0, DESK_SIZE.h - 0.05, 0));
    g.add(box(0.4, DESK_SIZE.h - 0.05, DESK_SIZE.d * 0.9, M.metal, DESK_SIZE.w / 2 - 0.22, 0, 0));
    g.add(box(0.05, DESK_SIZE.h - 0.05, 0.05, M.metal, -DESK_SIZE.w / 2 + 0.05, 0, -DESK_SIZE.d / 2 + 0.05));
    g.add(box(0.05, DESK_SIZE.h - 0.05, 0.05, M.metal, -DESK_SIZE.w / 2 + 0.05, 0, DESK_SIZE.d / 2 - 0.05));
    // Monitor faces the worker (who sits behind the desk, on the -z side).
    // Monitor on the right side, turned towards the worker, so it never hides the worker's head.
    const mon = new THREE.Group();
    mon.position.set(0.4, DESK_SIZE.h, 0.05);
    mon.rotation.y = Math.PI - 0.6;
    mon.add(box(0.46, 0.3, 0.05, M.dark, 0, 0.07, 0));
    mon.add(box(0.06, 0.07, 0.06, M.dark, 0, 0, 0));
    const screen = new THREE.MeshLambertMaterial({ color: '#1b2026', emissive: '#000000' });
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.24), screen);
    sm.position.set(0, 0.22, 0.027);
    mon.add(sm);
    g.add(mon);
    // Lamp on the camera-facing corner: red = needs you, green = done.
    g.add(box(0.03, 0.32, 0.03, M.metal, -DESK_SIZE.w / 2 + 0.15, DESK_SIZE.h, 0.18));
    const lamp = new THREE.MeshLambertMaterial({ color: '#555b63', emissive: '#000000' });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), lamp);
    head.position.set(-DESK_SIZE.w / 2 + 0.15, DESK_SIZE.h + 0.36, 0.18);
    g.add(head);
    root.add(g);
    return { lamp, screen };
  });

  // Cubicle row along the back wall.
  for (const [i, c] of CUBICLES.entries()) {
    root.add(box(CUBICLE_WIDTH - 0.2, 0.05, 0.6, M.wood, c.x, 0.7, CUBICLE_DESK_Z));
    root.add(box(0.5, 0.32, 0.05, M.dark, c.x, 0.75, CUBICLE_DESK_Z - 0.15));
    root.add(box(0.06, 0.95, 1.1, M.partition, c.x - CUBICLE_WIDTH / 2, 0, FLOOR.minZ + 0.55));
    if (i === CUBICLES.length - 1) root.add(box(0.06, 0.95, 1.1, M.partition, c.x + CUBICLE_WIDTH / 2, 0, FLOOR.minZ + 0.55));
  }

  // Curved reception counter facing the room, with the service bell.
  const counter = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 1.05, 10, 1, false, 0, Math.PI), M.reception);
  counter.position.set(RECEPTION.x - 0.35, 0.525, RECEPTION.z);
  root.add(counter);
  const bell = new THREE.Group();
  const bellDome = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), mat('#d8b84a'));
  bell.add(bellDome);
  bell.position.set(RECEPTION.x + 0.3, 1.05, RECEPTION.z);
  root.add(bell);

  // Shared standing table.
  const table = new THREE.Mesh(new THREE.CylinderGeometry(TABLE.r, TABLE.r, 0.05, 12), M.wood);
  table.position.set(TABLE.x, 1.05, TABLE.z);
  root.add(table);
  root.add(box(0.08, 1.05, 0.08, M.metal, TABLE.x, 0, TABLE.z));

  // Lounge corner (decoration in v1): couch, coffee table, plant.
  root.add(box(1.6, 0.45, 0.7, M.couch, 4.4, 0, -1.6));
  root.add(box(1.6, 0.5, 0.18, M.couch, 4.4, 0.25, -1.95));
  root.add(box(0.8, 0.35, 0.5, M.wood, 4.4, 0, -0.7));
  const plant = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 0), M.plant);
  plant.position.set(5.5, 0.75, -3.4);
  root.add(plant);
  root.add(box(0.35, 0.4, 0.35, M.trim, 5.5, 0, -3.4));

  const hitBox = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, WALL_HEIGHT + 0.6, D + 0.4), new THREE.MeshBasicMaterial());
  hitBox.position.set(0, (WALL_HEIGHT + 0.6) / 2 - 0.2, 0);
  hitBox.visible = false;
  root.add(hitBox);

  return { root, hitBox, desks, bell };
}
