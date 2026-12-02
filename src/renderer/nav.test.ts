import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakSpot, CUBICLES, cubicleSeat, DESKS, deskSeat, entrySpot, overflowSpot, receptionSpot, type Point } from './layout.ts';
import { reachable, walkPath } from './nav.ts';

const length = (from: Point, path: Point[]) => path.reduce((sum, p, i) => sum + Math.hypot(p.x - (i ? path[i - 1] : from).x, p.z - (i ? path[i - 1] : from).z), 0);

const targets: [string, Point][] = [
  ...DESKS.map((_, i) => [`desk ${i}`, deskSeat(i)] as [string, Point]),
  ...CUBICLES.map((_, i) => [`cubicle ${i}`, cubicleSeat(i)] as [string, Point]),
  ['reception', receptionSpot],
  ...[0, 1, 2, 3, 4, 5].map((i) => [`break ${i}`, breakSpot(i)] as [string, Point]),
  ...[0, 1, 2, 3, 4, 5].map((i) => [`overflow ${i}`, overflowSpot(i)] as [string, Point]),
];

test('every seat and spot is reachable from the elevator, through the door', () => {
  for (const [name, t] of targets) {
    assert.ok(reachable(entrySpot, t), `${name} unreachable`);
    const path = walkPath(entrySpot, t);
    assert.ok(path.length >= 2, `${name}: expected a route through the door, got a straight line`);
    const direct = Math.hypot(t.x - entrySpot.x, t.z - entrySpot.z);
    assert.ok(length(entrySpot, path) < direct * 2.2 + 3, `${name}: route too long`);
    // Crosses the hallway wall only through the door opening (z -2.0..-1.0).
    let prev: Point = entrySpot;
    for (const p of path) {
      if ((prev.x - -6.8) * (p.x - -6.8) < 0) {
        const z = prev.z + ((p.z - prev.z) * (-6.8 - prev.x)) / (p.x - prev.x);
        assert.ok(z > -2.0 && z < -1.0, `${name}: crosses the wall at z=${z.toFixed(2)}`);
      }
      prev = p;
    }
  }
});

test('desk to water cooler and back', () => {
  for (let i = 0; i < DESKS.length; i++) {
    assert.ok(reachable(deskSeat(i), breakSpot(i)));
    assert.ok(reachable(breakSpot(i), deskSeat(i)));
  }
});
