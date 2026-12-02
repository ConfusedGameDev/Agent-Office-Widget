// Office layout in metres (PRD §7). x = right, z = towards the camera, y = up.
// The floor spans x ∈ [-6, 6], z ∈ [-4, 4]; the back (z = -4) and left (x = -6) walls are shown,
// the front and right walls are the cut-away. Routes keep walkers off the furniture:
// door → hub → side aisle (x = -3.4) → a row lane → seat, or along the front walkway (z = 2.6).

export interface Spot {
  x: number;
  z: number;
  /** Facing direction, radians around +y (0 = facing +z, the camera). */
  face: number;
  /** Lane this spot is reached from: a z value via the side aisle, or 'front' via the front walkway. */
  lane: number | 'front';
  seated: boolean;
}

export const FLOOR = { minX: -6, maxX: 6, minZ: -4, maxZ: 4 };
export const WALL_HEIGHT = 2.6;

const SIDE_AISLE_X = -3.4;
const FRONT_WALK_Z = 2.6;
export const DOOR = { x: -6, z: 2.6 };
const HUB = { x: -5.0, z: FRONT_WALK_Z };

export const DESK_SIZE = { w: 1.3, d: 0.7, h: 0.74 };
const SEAT_BEHIND = 0.62;

/** Desk centres. 0–3 are the 2×2 cluster, 4–7 grow it to 2×4 (PRD §7). Workers sit behind, facing the camera. */
export const DESKS: { x: number; z: number }[] = [
  { x: -0.75, z: -1.1 },
  { x: 0.75, z: -1.1 },
  { x: -0.75, z: 1.0 },
  { x: 0.75, z: 1.0 },
  { x: -2.25, z: -1.1 },
  { x: 2.25, z: -1.1 },
  { x: -2.25, z: 1.0 },
  { x: 2.25, z: 1.0 },
];

export const deskSeat = (i: number): Spot => {
  const d = DESKS[i];
  const z = d.z - SEAT_BEHIND;
  return { x: d.x, z, face: 0, lane: z, seated: true };
};

/** Cubicles along the back wall; interns face the wall. */
export const CUBICLE_DESK_Z = -3.55;
export const CUBICLES: { x: number }[] = [-2.5, -1.0, 0.5, 2.0, 3.5, 5.0].map((x) => ({ x }));
export const CUBICLE_WIDTH = 1.5;
export const cubicleSeat = (i: number): Spot => ({ x: CUBICLES[i].x, z: -2.95, face: Math.PI, lane: -2.95, seated: true });

/** Reception counter by the door; escalated agents stand in front of it and ring the bell. */
export const RECEPTION = { x: -4.75, z: 0.7 };
export const receptionSpot: Spot = { x: -3.95, z: 0.7, face: -Math.PI / 2, lane: 'front', seated: false };

/** Shared standing table: overflow interns and desk-less sessions stand around it. */
export const TABLE = { x: 4.4, z: 1.7, r: 0.5 };
export const tableSpot = (i: number): Spot => {
  const a = Math.PI / 2 + (i % 8) * (Math.PI / 4);
  // Face the table: direction (-cos a, -sin a).
  return { x: TABLE.x + Math.cos(a) * 0.9, z: TABLE.z + Math.sin(a) * 0.9, face: Math.atan2(-Math.cos(a), -Math.sin(a)), lane: 'front', seated: false };
};

export const doorSpot: Spot = { x: DOOR.x + 0.35, z: DOOR.z, face: -Math.PI / 2, lane: 'front', seated: false };

export interface Point {
  x: number;
  z: number;
}

/** Waypoints from the hub to a spot. */
function route(s: Spot): Point[] {
  if (s === doorSpot) return [];
  if (s.lane === 'front') return [{ x: s.x, z: FRONT_WALK_Z }, s];
  return [{ x: SIDE_AISLE_X, z: FRONT_WALK_Z }, { x: SIDE_AISLE_X, z: s.lane }, { x: s.x, z: s.lane }, s];
}

/** Waypoints to walk from one spot to another (or from the door when `from` is undefined). */
export function walkPath(from: Spot | undefined, to: Spot): Point[] {
  const out = from ? [...route(from)].reverse() : [];
  out.push(HUB);
  if (to === doorSpot) out.push(doorSpot);
  else out.push(...route(to));
  // Drop consecutive duplicates.
  return out.filter((p, i) => i === 0 || Math.hypot(p.x - out[i - 1].x, p.z - out[i - 1].z) > 1e-3);
}
