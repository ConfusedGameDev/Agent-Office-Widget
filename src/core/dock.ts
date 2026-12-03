// Where the widget docks: a corner of a monitor. Pure, so Ctrl+Alt+P's cycling is testable
// (src/electron/window.ts applies it to real displays).
import type { DockCorner } from '../shared/ipc.ts';

export interface DisplayInfo {
  id: number;
  primary: boolean;
  bounds: { x: number; y: number; width: number; height: number };
}

/** Clockwise from the default corner. */
export const CORNER_CYCLE: DockCorner[] = ['bottom-right', 'bottom-left', 'top-left', 'top-right'];

/** Monitors left to right (then top to bottom): the order people number them in. */
export function orderDisplays<T extends DisplayInfo>(displays: T[]): T[] {
  return [...displays].sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
}

/** The saved monitor, or the primary when it's gone (unplugged, or ids changed after a reboot). */
export function resolveDisplay<T extends DisplayInfo>(displays: T[], monitor: number | null): T {
  return displays.find((d) => d.id === monitor) ?? displays.find((d) => d.primary) ?? displays[0];
}

/**
 * Ctrl+Alt+P: the next corner clockwise; after the last corner, the first corner of the next monitor
 * (left to right, wrapping). With one monitor it just cycles the corners.
 */
export function nextDock(displays: DisplayInfo[], monitor: number | null, dock: DockCorner): { monitor: number; dock: DockCorner } {
  const ordered = orderDisplays(displays);
  const current = resolveDisplay(ordered, monitor);
  const i = CORNER_CYCLE.indexOf(dock);
  if (i < CORNER_CYCLE.length - 1) return { monitor: current.id, dock: CORNER_CYCLE[i + 1] };
  const next = ordered[(ordered.indexOf(current) + 1) % ordered.length];
  return { monitor: next.id, dock: CORNER_CYCLE[0] };
}

/** Tray label: "Monitor 2 · 2560×1440 (main)". */
export function displayLabel(d: DisplayInfo, index: number): string {
  return `Monitor ${index + 1} · ${d.bounds.width}×${d.bounds.height}${d.primary ? ' (main)' : ''}`;
}
