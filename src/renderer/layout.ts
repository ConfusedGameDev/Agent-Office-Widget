// Office layout in metres (PRD §7): the US "The Office" floor plan, unbranded.
// x = right, z = towards the camera, y = up. Rotations (rot) are degrees around +y; rot 0 faces +z.
//
// This file is the source of truth for the office: the grey-box renderer draws it, nav.ts walks it,
// and M4 swaps each placement's box for the SM_ model of the same name. The Blender preview
// (art/blender/scripts/build_layout_v2.py) is a hand copy that has drifted slightly (annex wall,
// cubicle columns); next step: export this as JSON and have Blender read it.
//
// Left to right: hallway + elevator (arrivals) | reception, waiting couch, water-cooler corner |
// back row: manager's office, conference room, kitchen, break room | bullpen: 4 desk pairs |
// restrooms (front-right) | annex: 6 cubicles for sub-agents.

export interface Point {
  x: number;
  z: number;
}

export interface Spot extends Point {
  /** Facing direction, radians around +y (0 = facing +z, the camera). */
  face: number;
  seated: boolean;
}

export const FLOOR = { minX: -9, maxX: 9, minZ: -4.5, maxZ: 4.5 };
export const WALL_HEIGHT = 2.6;
/** Interior walls facing the camera are cut to this height (dollhouse) so the back rooms stay visible. */
export const LOW_WALL = 1.0;
export const WALL_T = 0.12;

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Desk-local offset (lx, lz) to world, rotated like three.js rotation.y. */
export function local(x: number, z: number, rotDeg: number, lx: number, lz: number): Point {
  const r = rad(rotDeg);
  return { x: x + lx * Math.cos(r) + lz * Math.sin(r), z: z - lx * Math.sin(r) + lz * Math.cos(r) };
}

// ------------------------------------------------------------------ floors and walls

export interface FloorRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  colour: string;
  /** Overlay drawn on top of a walkable floor (tiles); doesn't change walkability. */
  overlay?: boolean;
}

export const FLOORS: FloorRect[] = [
  { x0: -6.8, x1: 9, z0: -4.5, z1: 4.5, colour: '#7d8794' }, // carpet
  { x0: -9, x1: -6.8, z0: -4.5, z1: 0.5, colour: '#a39b8c' }, // hallway
  { x0: -0.6, x1: 2.6, z0: -4.5, z1: -2.0, colour: '#d9d6cf', overlay: true }, // kitchen tiles
  { x0: 4.2, x1: 5.5, z0: 2.2, z1: 4.5, colour: '#d9d6cf', overlay: true }, // restrooms
];

/** Axis-aligned wall along its centre line, WALL_T thick. `glass`: a glass pane from its top to 2.2 m. */
export interface Wall {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  h: number;
  y0?: number;
  glass?: boolean;
}

const BACK_Z = -2.0; // front line of the back-row rooms
const ANNEX_X = 5.5;
export const DOOR = { x: -6.8, z0: -2.0, z1: -1.0 }; // hallway -> office

export const WALLS: Wall[] = [
  // Outer walls (front and right are the cut-away).
  { x0: -9.06, z0: -4.56, x1: 9, z1: -4.56, h: WALL_HEIGHT },
  { x0: -9.06, z0: -4.5, x1: -9.06, z1: 0.5, h: WALL_HEIGHT },
  { x0: -9, z0: 0.5, x1: -6.8, z1: 0.5, h: LOW_WALL },
  { x0: -6.8, z0: -4.5, x1: -6.8, z1: DOOR.z0, h: WALL_HEIGHT },
  { x0: -6.8, z0: DOOR.z1, x1: -6.8, z1: 0.5, h: WALL_HEIGHT },
  { x0: -6.8, z0: DOOR.z0, x1: -6.8, z1: DOOR.z1, h: WALL_HEIGHT - 2.1, y0: 2.1 }, // lintel
  { x0: -6.86, z0: 0.5, x1: -6.86, z1: 4.5, h: WALL_HEIGHT },
  // Back row: full-height dividers; fronts cut low (glass above for the manager and conference room).
  ...[-4.2, -0.6, 2.6, ANNEX_X].map((x) => ({ x0: x, z0: -4.5, x1: x, z1: BACK_Z, h: WALL_HEIGHT })),
  { x0: -6.8, z0: BACK_Z, x1: -5.05, z1: BACK_Z, h: LOW_WALL, glass: true }, // manager, door -5.05..-4.15
  { x0: -4.15, z0: BACK_Z, x1: -1.4, z1: BACK_Z, h: LOW_WALL, glass: true }, // conference, door -1.4..-0.6
  { x0: 2.6, z0: BACK_Z, x1: 3.6, z1: BACK_Z, h: LOW_WALL }, // break room, door 3.6..4.5
  { x0: 4.5, z0: BACK_Z, x1: ANNEX_X, z1: BACK_Z, h: LOW_WALL },
  // Annex wall with the walkway opening (z -1.95..-0.85); restrooms with two doors.
  { x0: ANNEX_X, z0: -0.85, x1: ANNEX_X, z1: 4.5, h: LOW_WALL },
  { x0: 4.2, z0: 2.2, x1: 4.27, z1: 2.2, h: LOW_WALL },
  { x0: 4.77, z0: 2.2, x1: 4.92, z1: 2.2, h: LOW_WALL },
  { x0: 5.42, z0: 2.2, x1: ANNEX_X, z1: 2.2, h: LOW_WALL },
  { x0: 4.2, z0: 2.2, x1: 4.2, z1: 4.5, h: LOW_WALL },
  { x0: 4.85, z0: 2.2, x1: 4.85, z1: 4.5, h: LOW_WALL },
];

// ------------------------------------------------------------------ props

/** Size in the prop's local frame (w along x, d along z, h up), grey-box colour, and whether it blocks walking. */
export interface Footprint {
  w: number;
  d: number;
  h: number;
  colour: string;
  block: boolean;
  /** Box centre offset from the prop origin, local frame (e.g. the door leaf runs from its hinge). */
  ox?: number;
  oz?: number;
  /** y is the box centre (wall-mounted things), not its bottom. */
  centred?: boolean;
}

export const FOOTPRINTS: Record<string, Footprint> = {
  SM_Desk: { w: 1.3, d: 0.7, h: 0.74, colour: '#b08457', block: true },
  SM_OfficeChair: { w: 0.45, d: 0.45, h: 0.75, colour: '#d8d8d8', block: false },
  SM_DeskMonitor: { w: 0.46, d: 0.1, h: 0.37, colour: '#2b2f36', block: false },
  SM_Keyboard: { w: 0.36, d: 0.12, h: 0.03, colour: '#454b55', block: false },
  SM_DeskLamp: { w: 0.12, d: 0.12, h: 0.45, colour: '#8d949c', block: false },
  SM_NamePlate: { w: 0.22, d: 0.06, h: 0.05, colour: '#7a5a3a', block: false },
  SM_CubicleDesk: { w: 1.1, d: 0.6, h: 0.75, colour: '#b08457', block: true },
  SM_CubiclePartition: { w: 0.06, d: 1.1, h: 0.95, colour: '#7f93a3', block: true },
  SM_ReceptionCounter: { w: 0.9, d: 1.76, h: 1.05, colour: '#e8dfcc', block: true, ox: 0.45 },
  SM_ServiceBell: { w: 0.13, d: 0.13, h: 0.09, colour: '#d8b84a', block: false },
  SM_Couch: { w: 1.6, d: 0.7, h: 0.75, colour: '#5d6f8f', block: true },
  SM_Copier: { w: 0.7, d: 0.6, h: 1.0, colour: '#d6d8dc', block: true },
  SM_FilingCabinet: { w: 0.45, d: 0.6, h: 1.0, colour: '#8d949c', block: true },
  SM_BoxStack: { w: 0.5, d: 0.4, h: 0.9, colour: '#c49a6c', block: true },
  SM_WaterCooler: { w: 0.32, d: 0.32, h: 1.3, colour: '#e9eef2', block: true },
  SM_LowShelf: { w: 0.9, d: 0.35, h: 0.75, colour: '#c9ccd1', block: true },
  SM_Door: { w: 0.05, d: 1.0, h: 2.08, colour: '#6b4f36', block: false, oz: 0.5 },
  SM_Elevator: { w: 1.3, d: 0.15, h: 2.2, colour: '#9aa1a8', block: true },
  SM_Bookshelf: { w: 0.8, d: 0.3, h: 1.5, colour: '#7a5a3a', block: true },
  SM_ConferenceTable: { w: 2.0, d: 0.9, h: 0.72, colour: '#b08457', block: true },
  SM_KitchenCounter: { w: 2.2, d: 0.6, h: 0.9, colour: '#f2f2ee', block: true },
  SM_Fridge: { w: 0.7, d: 0.7, h: 1.8, colour: '#d6d8dc', block: true },
  SM_VendingMachine: { w: 0.8, d: 0.7, h: 1.8, colour: '#ffffff', block: true },
  SM_RoundTable: { w: 0.8, d: 0.8, h: 0.72, colour: '#b08457', block: true },
  SM_Plant: { w: 0.4, d: 0.4, h: 1.1, colour: '#4f8a4b', block: true },
  SM_WallClock: { w: 0.4, d: 0.04, h: 0.4, colour: '#2b2f36', block: false, centred: true },
  SM_CeilingLight: { w: 0.9, d: 0.08, h: 0.05, colour: '#fff3d6', block: false, centred: true },
};

export interface Placement {
  prop: string;
  x: number;
  z: number;
  y?: number;
  rot?: number;
  /** Runtime hook: `desk:N`, `screen:N`, `lamp:N` (bullpen desk N), `bell`, `door`. */
  tag?: string;
  /** Colour multiplied into the model's tint mask (vertex-colour alpha) and the grey box. */
  tint?: string;
}

export const DESK_TOP = 0.74;
const SEAT_BEHIND = 0.62;
/** Each desk of a pair turns this far from face-to-face towards the camera, so faces read 3/4. */
export const PAIR_TILT = 30;

/** Pair centres in the show's order: centre-left by reception, right of centre, front-centre, front-right. */
const PAIRS: Point[] = [
  { x: -1.75, z: 1.0 },
  { x: 1.3, z: 0.9 },
  { x: -0.5, z: 3.5 },
  { x: 2.55, z: 3.2 },
];

function pairDesks(c: Point) {
  const rot = 90 - PAIR_TILT;
  const t = rad(rot);
  const d = 0.35 * Math.sin(t) + 0.65 * Math.cos(t); // the desks' inner front corners meet
  return [
    { x: c.x - d, z: c.z, rot },
    { x: c.x + d, z: c.z, rot: -rot },
  ];
}

/** Bullpen desks; index = desk id (most used first). */
export const DESKS = PAIRS.flatMap(pairDesks);

export const CUBICLE_ROWS = [-2.9, -0.2, 2.5];
const CUBICLE_COLS = [6.8, 8.1];
/** Annex cubicles; index = cubicle id. Interns face the camera. */
export const CUBICLES: Point[] = CUBICLE_ROWS.flatMap((z) => CUBICLE_COLS.map((x) => ({ x, z })));

const RECEPTION = { x: -4.6, z: 0.5, rot: -45 };
/** Receptionist's seat, counter-local x (the counter's curved front is at +0.55..0.82). */
const RECEPTION_SEAT_LX = -0.2;
/** The manager's workstation (PRD §6.1). */
const MANAGER_DESK = { x: -5.5, z: -3.3, rot: 0 };
const COOLER = { x: -6.45, z: 3.5, rot: 90 };
const BREAK_TABLES: Point[] = [
  { x: 3.4, z: -2.95 },
  { x: 4.75, z: -2.95 },
];
const ELEVATOR = { x: -8.98, z: -1.5 };

function workstation(x: number, z: number, rot: number, id?: number): Placement[] {
  const at = (prop: string, lx: number, lz: number, y = 0, extra = 0, tag?: string): Placement => ({
    prop, ...local(x, z, rot, lx, lz), y, rot: rot + extra, tag,
  });
  // Monitor on the worker's right, its screen (local +z) turned to face the seat.
  const mx = 0.4, mz = 0.05;
  const monitorRot = (Math.atan2(0 - mx, -SEAT_BEHIND - mz) * 180) / Math.PI;
  const out = [
    at('SM_Desk', 0, 0, 0, 0, id !== undefined ? `desk:${id}` : undefined),
    at('SM_OfficeChair', 0, -SEAT_BEHIND),
    at('SM_DeskMonitor', mx, mz, DESK_TOP, monitorRot, id !== undefined ? `screen:${id}` : undefined),
    at('SM_Keyboard', -0.05, -0.15, DESK_TOP, 180),
  ];
  if (id !== undefined) {
    out.push(at('SM_DeskLamp', -0.5, 0.18, DESK_TOP, 0, `lamp:${id}`), at('SM_NamePlate', -0.15, 0.27, DESK_TOP));
  }
  return out;
}

function buildPlacements(): Placement[] {
  const p: Placement[] = [];
  DESKS.forEach((d, i) => p.push(...workstation(d.x, d.z, d.rot, i)));
  for (const c of PAIRS.slice(0, 2)) p.push({ prop: 'SM_LowShelf', x: c.x, z: c.z - 0.75 });

  // Annex: desks, chairs, monitors; a panel between the two columns. Open at the back: the aisle behind the seats.
  for (const c of CUBICLES) {
    p.push({ prop: 'SM_CubicleDesk', x: c.x, z: c.z });
    p.push({ prop: 'SM_OfficeChair', x: c.x, z: c.z - 0.6 });
    p.push({ prop: 'SM_DeskMonitor', x: c.x, z: c.z + 0.1, y: 0.75, rot: 180 });
  }
  for (const z of CUBICLE_ROWS) p.push({ prop: 'SM_CubiclePartition', x: (CUBICLE_COLS[0] + CUBICLE_COLS[1]) / 2, z: z - 0.3 });

  // Reception, entrance, waiting area, copier corner, water cooler.
  p.push({ prop: 'SM_ReceptionCounter', x: RECEPTION.x, z: RECEPTION.z, rot: RECEPTION.rot });
  // The receptionist's chair (PRD §6.1), behind the counter's work shelf, facing the bell side.
  p.push({ prop: 'SM_OfficeChair', ...local(RECEPTION.x, RECEPTION.z, RECEPTION.rot, RECEPTION_SEAT_LX, 0), rot: RECEPTION.rot + 90 });
  p.push({ prop: 'SM_ServiceBell', ...local(RECEPTION.x, RECEPTION.z, RECEPTION.rot, 0.65, 0), y: 1.05, tag: 'bell' });
  p.push({ prop: 'SM_Door', x: DOOR.x - 0.03, z: DOOR.z0, tag: 'door' });
  p.push({ prop: 'SM_Couch', x: -6.35, z: -0.15, rot: 90 });
  p.push({ prop: 'SM_Copier', x: -5.1, z: 2.25 });
  p.push({ prop: 'SM_FilingCabinet', x: -4.35, z: 2.25 });
  p.push({ prop: 'SM_FilingCabinet', x: -3.85, z: 2.25 });
  p.push({ prop: 'SM_WaterCooler', x: COOLER.x, z: COOLER.z, rot: COOLER.rot });
  p.push({ prop: 'SM_BoxStack', x: -6.4, z: 4.1, rot: 15 });

  // Hallway.
  p.push({ prop: 'SM_Elevator', x: ELEVATOR.x, z: ELEVATOR.z, rot: 90 });
  p.push({ prop: 'SM_Plant', x: -8.6, z: 0.1 });

  // Manager's office.
  p.push(...workstation(MANAGER_DESK.x, MANAGER_DESK.z, MANAGER_DESK.rot));
  p.push({ prop: 'SM_FilingCabinet', x: -6.45, z: -2.6, rot: 90 });
  p.push({ prop: 'SM_Bookshelf', x: -4.75, z: -4.3, rot: 180 });

  // Conference room (reserved for Agent Teams).
  p.push({ prop: 'SM_ConferenceTable', x: -2.4, z: -3.2 });
  for (const x of [-3.1, -2.4, -1.7]) {
    p.push({ prop: 'SM_OfficeChair', x, z: -3.95 });
    p.push({ prop: 'SM_OfficeChair', x, z: -2.45, rot: 180 });
  }

  // Kitchen.
  p.push({ prop: 'SM_KitchenCounter', x: 1.25, z: -4.15 });
  p.push({ prop: 'SM_Fridge', x: -0.15, z: -4.1 });

  // Break room: vending machines along the back, round tables with chairs (overflow interns sit here).
  ['#3d6fa8', '#2b2f36', '#c0443c'].forEach((tint, i) => p.push({ prop: 'SM_VendingMachine', x: 3.1 + i * 0.95, z: -4.1, tint }));
  for (const t of BREAK_TABLES) {
    p.push({ prop: 'SM_RoundTable', x: t.x, z: t.z });
    for (const s of tableSeats(t)) p.push({ prop: 'SM_OfficeChair', x: s.x, z: s.z, rot: (s.face * 180) / Math.PI });
  }

  // Back-wall details.
  p.push({ prop: 'SM_WallClock', x: 1.0, z: -4.43, y: 1.95 });
  for (const x of [-5.5, -2.4, 4.2, 7.4]) p.push({ prop: 'SM_CeilingLight', x, z: -4.42, y: 2.36 });
  return p;
}

function tableSeats(t: Point): Spot[] {
  return [0, 120, 240].map((a) => {
    const r = rad(a);
    return { x: t.x + Math.sin(r) * 0.6, z: t.z + Math.cos(r) * 0.6, face: r + Math.PI, seated: true };
  });
}

export const PLACEMENTS: Placement[] = buildPlacements();

// ------------------------------------------------------------------ spots

const faceTowards = (from: Point, to: Point) => Math.atan2(to.x - from.x, to.z - from.z);

/** Where agents appear and leave: in front of the elevator. */
export const entrySpot: Spot = { x: ELEVATOR.x + 0.45, z: ELEVATOR.z, face: Math.PI / 2, seated: false };

export const deskSeat = (i: number): Spot => {
  const d = DESKS[i];
  return { ...local(d.x, d.z, d.rot, 0, -SEAT_BEHIND), face: rad(d.rot), seated: true };
};

export const cubicleSeat = (i: number): Spot => {
  const c = CUBICLES[i];
  return { x: c.x, z: c.z - 0.6, face: 0, seated: true };
};

/** Escalated agents stand in front of the counter, facing it, and ring the bell. */
export const receptionSpot: Spot = (() => {
  const p = local(RECEPTION.x, RECEPTION.z, RECEPTION.rot, 1.3, 0);
  return { ...p, face: faceTowards(p, RECEPTION), seated: false };
})();

/** Staff seats (PRD §6.1): always occupied, never walked to. */
export const receptionistSeat: Spot = (() => {
  const p = local(RECEPTION.x, RECEPTION.z, RECEPTION.rot, RECEPTION_SEAT_LX, 0);
  return { ...p, face: faceTowards(p, local(RECEPTION.x, RECEPTION.z, RECEPTION.rot, 1, 0)), seated: true };
})();
export const managerSeat: Spot = { ...local(MANAGER_DESK.x, MANAGER_DESK.z, MANAGER_DESK.rot, 0, -SEAT_BEHIND), face: rad(MANAGER_DESK.rot), seated: true };

/** Overflow (no desk or cubicle free): the break-room table chairs. */
const OVERFLOW = BREAK_TABLES.flatMap(tableSeats);
export const overflowSpot = (i: number): Spot => OVERFLOW[i % OVERFLOW.length];

/** On break: standing around the water cooler, facing it. */
const BREAK: Point[] = [
  { x: -5.65, z: 2.85 },
  { x: -5.35, z: 3.5 },
  { x: -5.55, z: 4.15 },
  { x: -4.75, z: 3.05 },
  { x: -4.55, z: 3.8 },
  { x: -4.95, z: 4.3 },
];
export const breakSpot = (i: number): Spot => {
  const p = BREAK[i % BREAK.length];
  return { ...p, face: faceTowards(p, COOLER), seated: false };
};

/** Points the default camera must keep in view: floor outline and the tops of the walls that are drawn. */
export const FRAMING: { x: number; y: number; z: number }[] = [
  { x: -9.2, y: -0.15, z: -4.7 },
  { x: 9.15, y: -0.15, z: -4.7 },
  { x: -9.2, y: -0.15, z: 0.65 },
  { x: -7, y: -0.15, z: 4.65 },
  { x: 9.15, y: -0.15, z: 4.65 },
  { x: -9.2, y: WALL_HEIGHT, z: -4.7 },
  { x: 9.15, y: WALL_HEIGHT, z: -4.7 },
  { x: -9.2, y: WALL_HEIGHT, z: 0.5 },
  { x: -7, y: WALL_HEIGHT, z: 4.5 },
];
