// Desk and cubicle assignment (PRD §2, §5.3, §7).
// Desks stick to a project folder: the same project tends to get the same desk.

export const DESK_COUNT = 8;
export const CUBICLE_COUNT = 6;

/** Session colours per desk: orange, teal, purple, yellow, then 4 more (PRD §6). */
export const DESK_COLOURS = ['#f28c28', '#1fb5a8', '#8e5bd6', '#f2c230', '#e0569b', '#3c7be0', '#5bbf4a', '#d9483b'];

const normCwd = (cwd: string) => cwd.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

export class DeskPool {
  private taken = new Map<number, string>(); // deskId -> agent id
  private lastDeskForCwd = new Map<string, number>();
  private cubicles = new Map<number, string>(); // cubicleId -> agent id

  takeDesk(agentId: string, cwd: string): number | null {
    const key = normCwd(cwd);
    const preferred = this.lastDeskForCwd.get(key);
    let desk: number | null = null;
    if (preferred !== undefined && !this.taken.has(preferred)) desk = preferred;
    else {
      // Free desks never claimed by another folder first, so other projects keep their desks too.
      const claimed = new Set(this.lastDeskForCwd.values());
      for (let d = 0; d < DESK_COUNT && desk === null; d++) if (!this.taken.has(d) && !claimed.has(d)) desk = d;
      for (let d = 0; d < DESK_COUNT && desk === null; d++) if (!this.taken.has(d)) desk = d;
    }
    if (desk === null) return null;
    this.taken.set(desk, agentId);
    this.lastDeskForCwd.set(key, desk);
    return desk;
  }

  releaseDesk(desk: number | null, agentId: string) {
    if (desk !== null && this.taken.get(desk) === agentId) this.taken.delete(desk);
  }

  /** Free cubicle nearest the parent's desk, or null = stand at the shared table. */
  takeCubicle(agentId: string, parentDesk: number | null): number | null {
    const anchor = parentDesk === null ? 0 : (parentDesk * (CUBICLE_COUNT - 1)) / (DESK_COUNT - 1);
    const order = [...Array(CUBICLE_COUNT).keys()].sort((a, b) => Math.abs(a - anchor) - Math.abs(b - anchor) || a - b);
    const free = order.find((c) => !this.cubicles.has(c));
    if (free === undefined) return null;
    this.cubicles.set(free, agentId);
    return free;
  }

  releaseCubicle(cubicle: number | null, agentId: string) {
    if (cubicle !== null && this.cubicles.get(cubicle) === agentId) this.cubicles.delete(cubicle);
  }
}
