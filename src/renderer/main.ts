// Renderer: three.js office + capsule actors driven by engine snapshots (PRD §5.4).
import * as THREE from 'three';
import type { AgentView, Snapshot } from '../core/types.ts';
import type { OfficeApi, WindowMode } from '../shared/ipc.ts';
import { Actor } from './actors.ts';
import { CameraRig } from './camera.ts';
import { buildOffice } from './office.ts';

declare global {
  interface Window {
    office: OfficeApi;
  }
}

const api = window.office;
const FPS: Record<WindowMode, number> = { widget: 15, full: 60 };

// ---------------------------------------------------------------- scene

const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'low-power' });
renderer.setClearColor(0x000000, 0);
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight('#fffaf0', '#7d776c', 1.9));
const sun = new THREE.DirectionalLight('#ffffff', 1.4);
sun.position.set(4, 10, 6);
scene.add(sun);

const office = buildOffice();
scene.add(office.root);
const rig = new CameraRig();
const actors = new Map<string, Actor>();

let mode: WindowMode = 'widget';
let firstSnapshot = true;

// ---------------------------------------------------------------- snapshots

function apply(s: Snapshot) {
  const seen = new Set<string>();
  let overflow = 0;
  for (const v of s.agents) {
    seen.add(v.id);
    const atTable = (v.kind === 'session' && v.deskId === null) || (v.kind === 'subagent' && v.cubicleId === null);
    const idx = atTable ? overflow++ : 0;
    let a = actors.get(v.id);
    if (!a) {
      a = new Actor(v);
      actors.set(v.id, a);
      scene.add(a.group);
      if (firstSnapshot) a.teleport(v, idx);
    }
    a.update(v, idx);
  }
  for (const [id, a] of actors) if (!seen.has(id)) a.remove();
  firstSnapshot = false;
  updateDesks(s.agents);
  updateBadge(s);
  wake();
}

const LAMP = { off: new THREE.Color('#000000'), red: new THREE.Color('#ff2a1a'), green: new THREE.Color('#3dff4a') };
const SCREEN: Partial<Record<AgentView['state'], string>> = { running: '#1f8f55', typing: '#2a6fb0', reading: '#8a8f99', thinking: '#4b5563' };

function updateDesks(agents: AgentView[]) {
  office.desks.forEach((d, i) => {
    const v = agents.find((a) => a.kind === 'session' && a.deskId === i && a.state !== 'leaving');
    const attn = v && (v.state === 'raiseHand' || v.state === 'escalated');
    d.lamp.emissive.copy(attn ? LAMP.red : v?.state === 'dancing' ? LAMP.green : LAMP.off);
    d.lamp.color.set(attn ? '#ff6a5a' : v?.state === 'dancing' ? '#8dff94' : '#555b63');
    d.screen.emissive.set(v ? SCREEN[v.state] ?? '#30363f' : '#000000');
  });
}

const badge = document.getElementById('badge')!;
function updateBadge(s: Snapshot) {
  const c = s.counts;
  badge.textContent = `${c.raiseHand} 🙋 · ${c.dancing} 💃 · ${c.working} ⌨`;
  badge.classList.toggle('alert', c.raiseHand > 0);
}

// ---------------------------------------------------------------- modes

function setMode(m: WindowMode) {
  mode = m;
  document.body.classList.toggle('full', m === 'full');
  renderer.setPixelRatio(m === 'full' ? Math.min(2, window.devicePixelRatio) : 1);
  rig.setMode(m);
  interactive = null;
  resize();
}

function resize() {
  dirty = true;
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  rig.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);

// ---------------------------------------------------------------- input

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let interactive: boolean | null = null;
let dragging = false;
let moved = 0;

function rayFrom(e: MouseEvent) {
  ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, rig.camera);
}

function overDiorama(e: MouseEvent) {
  rayFrom(e);
  return raycaster.intersectObject(office.hitBox, false).length > 0;
}

function actorAt(e: MouseEvent): string | undefined {
  rayFrom(e);
  const hits = raycaster.intersectObjects([...actors.values()].flatMap((a) => a.pickables), false);
  return hits[0]?.object.userData.actorId;
}

function setInteractive(on: boolean) {
  if (mode !== 'widget' || on === interactive) return;
  interactive = on;
  api.setInteractive(on);
}

// In widget mode the window ignores the mouse but Electron forwards moves, so hovering can be detected.
window.addEventListener('mousemove', (e) => {
  if (mode !== 'widget') return;
  const over = overDiorama(e);
  setInteractive(over || dragging);
  if (over) rig.cursorEntered();
  else if (!dragging) rig.cursorLeft(performance.now()); // the idle check picks up the ease-back
});
document.addEventListener('mouseleave', () => {
  if (dragging) return;
  setInteractive(false);
  rig.cursorLeft(performance.now());
});

const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  dragging = true;
  moved = 0;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  moved += Math.abs(e.movementX) + Math.abs(e.movementY);
  rig.drag(e.movementX, e.movementY);
  wake();
});
canvas.addEventListener('pointerup', (e) => {
  if (!dragging) return;
  dragging = false;
  canvas.releasePointerCapture(e.pointerId);
  if (moved < 4) {
    const id = actorAt(e);
    if (id) api.acknowledge(id); // M5 also brings its terminal to the front
  }
  if (mode === 'widget' && !overDiorama(e)) {
    setInteractive(false);
    rig.cursorLeft(performance.now());
  }
});
canvas.addEventListener('dblclick', (e) => {
  if (mode === 'widget' && !actorAt(e)) api.setMode('full');
});
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    rig.wheel(e.deltaY);
    wake();
  },
  { passive: false },
);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && mode === 'full') api.setMode('widget');
  if (e.key === 'F11') {
    e.preventDefault();
    api.toggleFullscreen();
  }
});
document.getElementById('back')!.addEventListener('click', () => api.setMode('widget'));

// ---------------------------------------------------------------- loop

let last = performance.now();
const clock0 = performance.now();

/** Something outside the actors changed (snapshot, resize, input): draw at least one frame. */
let dirty = true;
const IDLE_CHECK_MS = 250;

// Widget mode is paced by a timer, not requestAnimationFrame: rAF wakes at the monitor's refresh rate
// (often 144 Hz) even when frames are skipped. Nothing moving = nothing drawn.
function frame() {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = (now - clock0) / 1000;
  let moving = false;
  for (const [id, a] of actors) {
    if (a.tick(dt, t)) moving = true;
    if (a.gone) {
      scene.remove(a.group);
      a.dispose();
      actors.delete(id);
      dirty = true;
    }
  }
  if (rig.update(dt, now)) moving = true;
  if (moving || dirty) {
    renderer.render(scene, rig.camera);
    dirty = false;
  }
  schedule(moving);
}

// Exactly one pending frame at a time: a timer (widget, or idle) or an animation frame (full mode, moving).
let timer: ReturnType<typeof setTimeout> | undefined;
let raf: number | undefined;
let idle = false;

function schedule(moving: boolean) {
  idle = !moving;
  timer = raf = undefined;
  if (document.hidden) return; // resumed by visibilitychange
  if (mode === 'full' && moving) raf = requestAnimationFrame(() => frame());
  else timer = setTimeout(frame, moving ? 1000 / FPS[mode] : IDLE_CHECK_MS);
}

/** Run a frame now, replacing whatever was pending. */
function restart() {
  clearTimeout(timer);
  if (raf !== undefined) cancelAnimationFrame(raf);
  last = performance.now();
  frame();
}

/** Something changed (snapshot, input): redraw, and if the loop is idling, don't wait for the idle check. */
function wake() {
  dirty = true;
  if (idle) restart();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  dirty = true;
  restart();
});

// Read by the dev capture hook in main.
(window as unknown as { __debug: () => unknown }).__debug = () => ({
  w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio,
  cam: rig.camera.position.toArray().map((n) => +n.toFixed(2)), aspect: rig.camera.aspect, fov: rig.camera.fov,
});

setMode('widget');
api.onMode(setMode);
api.onSnapshot(apply);
frame();
