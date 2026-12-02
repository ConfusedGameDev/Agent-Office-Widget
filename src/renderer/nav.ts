// Walking routes: A* on a 10 cm grid built from the layout (floors walkable; walls and blocking
// furniture, grown by the agent's radius, not). Paths are smoothed by line of sight, so agents walk
// straight lines between corners. Seats sit inside furniture clearance, so the last leg from the
// nearest free cell to the seat is taken directly.
import { FLOORS, FOOTPRINTS, PLACEMENTS, WALLS, WALL_T, type Point } from './layout.ts';

const CELL = 0.1;
const RADIUS = 0.17;
const X0 = Math.min(...FLOORS.map((f) => f.x0));
const Z0 = Math.min(...FLOORS.map((f) => f.z0));
const NX = Math.ceil((Math.max(...FLOORS.map((f) => f.x1)) - X0) / CELL);
const NZ = Math.ceil((Math.max(...FLOORS.map((f) => f.z1)) - Z0) / CELL);

const cx = (i: number) => X0 + (i + 0.5) * CELL;
const cz = (j: number) => Z0 + (j + 0.5) * CELL;
const ci = (x: number) => Math.min(NX - 1, Math.max(0, Math.floor((x - X0) / CELL)));
const cj = (z: number) => Math.min(NZ - 1, Math.max(0, Math.floor((z - Z0) / CELL)));

/** 1 = walkable. Exported for tests. */
export const grid: Uint8Array = buildGrid();

function buildGrid() {
  const g = new Uint8Array(NX * NZ);
  const floors = FLOORS.filter((f) => !f.overlay);
  const onFloor = (x: number, z: number) => floors.some((f) => x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1);
  for (let j = 0; j < NZ; j++) {
    for (let i = 0; i < NX; i++) {
      const x = cx(i), z = cz(j);
      // Inside the union of floors with RADIUS clearance (floors meet at seams; walls decide crossings).
      const ok = onFloor(x - RADIUS, z - RADIUS) && onFloor(x + RADIUS, z - RADIUS) && onFloor(x - RADIUS, z + RADIUS) && onFloor(x + RADIUS, z + RADIUS);
      g[j * NX + i] = ok ? 1 : 0;
    }
  }
  const r = WALL_T / 2 + RADIUS;
  for (const w of WALLS) {
    if ((w.y0 ?? 0) > 1.5) continue; // lintels: walk under
    const minX = Math.min(w.x0, w.x1) - r, maxX = Math.max(w.x0, w.x1) + r;
    const minZ = Math.min(w.z0, w.z1) - r, maxZ = Math.max(w.z0, w.z1) + r;
    for (let j = cj(minZ); j <= cj(maxZ); j++) {
      for (let i = ci(minX); i <= ci(maxX); i++) {
        if (cx(i) >= minX && cx(i) <= maxX && cz(j) >= minZ && cz(j) <= maxZ) g[j * NX + i] = 0;
      }
    }
  }
  for (const p of PLACEMENTS) {
    const f = FOOTPRINTS[p.prop];
    if (!f?.block || (p.y ?? 0) > 0.5) continue;
    const a = ((p.rot ?? 0) * Math.PI) / 180;
    const c = Math.cos(a), s = Math.sin(a);
    const hw = f.w / 2 + RADIUS, hd = f.d / 2 + RADIUS;
    const reach = Math.hypot(hw, hd) + Math.abs(f.ox ?? 0) + Math.abs(f.oz ?? 0);
    for (let j = cj(p.z - reach); j <= cj(p.z + reach); j++) {
      for (let i = ci(p.x - reach); i <= ci(p.x + reach); i++) {
        const dx = cx(i) - p.x, dz = cz(j) - p.z;
        const lx = dx * c - dz * s - (f.ox ?? 0);
        const lz = dx * s + dz * c - (f.oz ?? 0);
        if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) g[j * NX + i] = 0;
      }
    }
  }
  return g;
}

const free = (i: number, j: number) => i >= 0 && j >= 0 && i < NX && j < NZ && grid[j * NX + i] === 1;

/** Nearest walkable cell to a point (breadth-first over growing rings). */
function nearestFree(p: Point): [number, number] | null {
  const i0 = ci(p.x), j0 = cj(p.z);
  for (let r = 0; r < 30; r++) {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let j = j0 - r; j <= j0 + r; j++) {
      for (let i = i0 - r; i <= i0 + r; i++) {
        if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r || !free(i, j)) continue;
        const d = (cx(i) - p.x) ** 2 + (cz(j) - p.z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = [i, j];
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Straight walkable line between two cells (sampled at half-cell steps). */
function clear(a: Point, b: Point) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL * 0.5));
  for (let k = 1; k < n; k++) {
    const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n;
    if (!free(ci(x), cj(z))) return false;
  }
  return true;
}

const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]] as const;

function astar(s: [number, number], t: [number, number]): Point[] | null {
  const N = NX * NZ;
  const gScore = new Float32Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const start = s[1] * NX + s[0], goal = t[1] * NX + t[0];
  const h = (k: number) => Math.hypot((k % NX) - t[0], Math.floor(k / NX) - t[1]);
  // Binary heap of [f, cell].
  const heap: [number, number][] = [[h(start), start]];
  const push = (e: [number, number]) => {
    heap.push(e);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p][0] <= heap[k][0]) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1;
        let m = k;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top;
  };
  gScore[start] = 0;
  while (heap.length) {
    const [, k] = pop();
    if (k === goal) break;
    if (closed[k]) continue;
    closed[k] = 1;
    const i = k % NX, j = Math.floor(k / NX);
    for (const [di, dj, cost] of DIRS) {
      const ni = i + di, nj = j + dj;
      if (!free(ni, nj)) continue;
      if (di && dj && (!free(i + di, j) || !free(i, j + dj))) continue; // no corner cutting
      const nk = nj * NX + ni;
      const g = gScore[k] + cost;
      if (g < gScore[nk]) {
        gScore[nk] = g;
        came[nk] = k;
        push([g + h(nk), nk]);
      }
    }
  }
  if (start !== goal && came[goal] < 0) return null;
  const cells: Point[] = [];
  for (let k = goal; k !== -1; k = k === start ? -1 : came[k]) cells.push({ x: cx(k % NX), z: cz(Math.floor(k / NX)) });
  return cells.reverse();
}

/** True if A* finds a route (walkPath falls back to a straight line when it doesn't). */
export function reachable(from: Point, to: Point): boolean {
  const s = nearestFree(from), t = nearestFree(to);
  return !!s && !!t && astar(s, t) !== null && Math.hypot(cx(t[0]) - to.x, cz(t[1]) - to.z) < 0.6;
}

/** Waypoints from `from` to `to`, excluding `from`, ending exactly at `to`. */
export function walkPath(from: Point, to: Point): Point[] {
  const s = nearestFree(from), t = nearestFree(to);
  if (!s || !t) return [{ x: to.x, z: to.z }];
  const cells = astar(s, t);
  if (!cells) return [{ x: to.x, z: to.z }];
  const pts: Point[] = [{ x: from.x, z: from.z }, ...cells, { x: to.x, z: to.z }];
  // String-pull: from each kept point, jump to the furthest point still in straight sight.
  // The first and last legs (into/out of seats) are allowed even through clearance.
  const out: Point[] = [];
  let a = 0;
  while (a < pts.length - 1) {
    let b = pts.length - 1;
    while (b > a + 1 && !(clear(pts[a], pts[b]) || (a === 0 && b === 1) || (b === pts.length - 1 && a === pts.length - 2))) b--;
    out.push(pts[b]);
    a = b;
  }
  return out;
}
