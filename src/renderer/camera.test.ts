import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CameraRig } from './camera.ts';

function fullRig() {
  const rig = new CameraRig();
  rig.setMode('full');
  rig.resize(1600, 900);
  for (let i = 0; i < 200; i++) rig.update(0.05, i * 50); // settle the orbit
  return rig;
}

const dir = (rig: CameraRig) => rig.camera.getWorldDirection(new THREE.Vector3());

test('Tab only flies in full mode', () => {
  const rig = new CameraRig();
  rig.setMode('widget');
  rig.toggleFly();
  assert.equal(rig.fly, false);
  assert.equal(rig.key('KeyW', true), false);
});

test('fly starts where the orbit camera is, looking the same way', () => {
  const rig = fullRig();
  const pos = rig.camera.position.clone();
  const before = dir(rig);
  rig.toggleFly();
  rig.update(0.016, 0);
  assert.ok(rig.camera.position.distanceTo(pos) < 1e-6);
  assert.ok(dir(rig).angleTo(before) < 1e-3, `turned by ${dir(rig).angleTo(before)}`);
});

test('W moves forward on the floor plane, E lifts, Shift is faster', () => {
  const rig = fullRig();
  rig.toggleFly();
  rig.update(0.016, 0);
  const start = rig.camera.position.clone();
  const flat = dir(rig).setY(0).normalize();

  assert.equal(rig.key('KeyW', true), true);
  assert.equal(rig.update(0.5, 0), true, 'moving keeps the loop drawing');
  const step = rig.camera.position.clone().sub(start);
  assert.ok(Math.abs(step.y) < 1e-9, 'W stays level');
  assert.ok(Math.abs(step.length() - 1.5) < 1e-6, `3 m/s for 0.5 s, got ${step.length()}`);
  assert.ok(step.normalize().dot(flat) > 0.999, 'along the view direction');
  rig.key('KeyW', false);
  assert.equal(rig.update(0.5, 0), false, 'still when no key is held');

  const y = rig.camera.position.y;
  rig.key('KeyQ', true);
  rig.key('ShiftLeft', true);
  rig.update(0.1, 0);
  assert.ok(Math.abs(y - rig.camera.position.y - 0.9) < 1e-6, 'Shift triples the speed');
});

test('fly stays inside the office bounds', () => {
  const rig = fullRig();
  rig.toggleFly();
  rig.key('KeyQ', true);
  for (let i = 0; i < 100; i++) rig.update(0.1, 0);
  assert.ok(rig.camera.position.y >= 0.4 - 1e-9);
  rig.releaseKeys();
  rig.key('KeyA', true);
  for (let i = 0; i < 200; i++) rig.update(0.1, 0);
  assert.ok(Math.abs(rig.camera.position.x) <= 21 + 1e-9);
});

test('drag looks around in fly mode; leaving fly or full mode returns to the orbit', () => {
  const rig = fullRig();
  rig.toggleFly();
  rig.update(0.016, 0);
  const before = dir(rig);
  rig.drag(100, 0);
  rig.update(0.016, 0);
  assert.ok(dir(rig).angleTo(before) > 0.3);
  rig.setMode('widget');
  assert.equal(rig.fly, false);
});
