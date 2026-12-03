import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayLabel, nextDock, orderDisplays, resolveDisplay, type DisplayInfo } from './dock.ts';

const main: DisplayInfo = { id: 10, primary: true, bounds: { x: 0, y: 0, width: 2560, height: 1440 } };
const left: DisplayInfo = { id: 20, primary: false, bounds: { x: -1920, y: 200, width: 1920, height: 1080 } };
const right: DisplayInfo = { id: 30, primary: false, bounds: { x: 2560, y: 0, width: 1920, height: 1080 } };

test('one monitor: corners cycle clockwise and wrap', () => {
  const seen = [];
  let s: { monitor: number | null; dock: 'bottom-right' | 'bottom-left' | 'top-left' | 'top-right' } = { monitor: null, dock: 'bottom-right' };
  for (let i = 0; i < 4; i++) {
    s = nextDock([main], s.monitor, s.dock);
    seen.push(s.dock);
  }
  assert.deepEqual(seen, ['bottom-left', 'top-left', 'top-right', 'bottom-right']);
  assert.equal(s.monitor, 10);
});

test('several monitors: after the last corner, the next monitor left to right, wrapping', () => {
  const all = [main, right, left]; // any order from the OS
  assert.deepEqual(orderDisplays(all).map((d) => d.id), [20, 10, 30]);
  assert.deepEqual(nextDock(all, 10, 'top-right'), { monitor: 30, dock: 'bottom-right' });
  assert.deepEqual(nextDock(all, 30, 'top-right'), { monitor: 20, dock: 'bottom-right' });
  assert.deepEqual(nextDock(all, 20, 'bottom-right'), { monitor: 20, dock: 'bottom-left' });
});

test('a monitor that is gone falls back to the primary', () => {
  assert.equal(resolveDisplay([left, main], 999).id, 10);
  assert.equal(resolveDisplay([left, main], null).id, 10);
  assert.deepEqual(nextDock([left, main], 999, 'top-right'), { monitor: 20, dock: 'bottom-right' });
});

test('labels number monitors left to right and mark the main one', () => {
  assert.equal(displayLabel(main, 1), 'Monitor 2 · 2560×1440 (main)');
  assert.equal(displayLabel(left, 0), 'Monitor 1 · 1920×1080');
});
