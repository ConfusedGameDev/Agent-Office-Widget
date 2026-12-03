// Renderer: three.js office + capsule actors driven by engine snapshots (PRD §5.4).
import * as THREE from 'three';
import type { AgentView, Snapshot } from '../core/types.ts';
import type { OfficeApi, WindowMode } from '../shared/ipc.ts';
import { Actor, Motion } from './actors.ts';
import { CameraRig } from './camera.ts';
import { Details } from './details.ts';
import { loadAssets, type Assets } from './assets.ts';
import { buildModelOffice, buildOffice, type Office } from './office.ts';
import { OfficeFx } from './officeFx.ts';
import { play as playSound, setMuted } from './sounds.ts';
import { usageLevel } from '../core/usage.ts';
import { Staff, type StaffId } from './staff.ts';

declare global {
  interface Window {
    office: OfficeApi;
  }
}

const api = window.office;
const FPS: Record<WindowMode, number> = { widget: 15, full: 60 };
/** Only slow idle loops on screen (sitting idle, chatting at the cooler): draw at this rate. */
const AMBIENT_FPS: Record<WindowMode, number> = { widget: 6, full: 20 };

// ---------------------------------------------------------------- scene

const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'low-power' });
renderer.setClearColor(0x000000, 0);
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight('#fffaf0', '#7d776c', 1.9));
const sun = new THREE.DirectionalLight('#ffffff', 1.4);
sun.position.set(4, 10, 6);
scene.add(sun);

// Grey box first (instant), then the models once loaded; the grey box stays if loading fails.
let office: Office = buildOffice();
scene.add(office.root);
let assets: Assets | undefined;
let lastSnapshot: Snapshot | undefined;
let fx: OfficeFx | undefined;
/** Arrivals leave the elevator one by one, this far apart. */
const ARRIVAL_GAP_MS = 800;
let nextArrivalAt = 0;
/** Last state per agent, for one-shot sounds on transitions. */
const prevState = new Map<string, AgentView['state']>();
const rig = new CameraRig();
const actors = new Map<string, Actor>();
/** Receptionist and manager (PRD §6.1): always there, not agents. */
const staff = new Map<StaffId, Staff>((['receptionist', 'manager'] as const).map((id) => [id, new Staff(id)]));
for (const s of staff.values()) scene.add(s.group);
const details = new Details(document.getElementById('details')!);
details.onChange = () => wake();

let mode: WindowMode = 'widget';
let firstSnapshot = true;

// ---------------------------------------------------------------- snapshots

function apply(s: Snapshot) {
  lastSnapshot = s;
  const seen = new Set<string>();
  let overflow = 0;
  let onBreak = 0;
  for (const v of s.agents) {
    seen.add(v.id);
    const before = prevState.get(v.id);
    if (!firstSnapshot && before !== v.state) {
      if (v.state === 'raiseHand') playSound('chime');
      if (v.state === 'dancing') playSound('jingle');
    }
    prevState.set(v.id, v.state);
    const atTable = (v.kind === 'session' && v.deskId === null) || (v.kind === 'subagent' && v.cubicleId === null);
    const idx = v.onBreak ? onBreak++ : atTable ? overflow++ : 0;
    let a = actors.get(v.id);
    if (!a) {
      a = new Actor(v);
      if (assets) a.useModel(assets);
      actors.set(v.id, a);
      scene.add(a.group);
      if (firstSnapshot) a.teleport(v, idx);
      else {
        const now = performance.now();
        const at = Math.max(now, nextArrivalAt);
        nextArrivalAt = at + ARRIVAL_GAP_MS;
        a.wait((at - now) / 1000);
      }
    }
    a.update(v, idx);
  }
  for (const [id, a] of actors) if (!seen.has(id)) a.remove();
  for (const id of prevState.keys()) if (!seen.has(id)) prevState.delete(id);
  firstSnapshot = false;
  updateDesks(s.agents);
  updateBadge(s);
  details.update(s.agents);
  details.setUsage(s.usage);
  staff.get('receptionist')!.setUsageIcon(usageLevel(s.usage));
  staff.get('receptionist')!.setAlert(s.agents.some((a) => a.state === 'escalated'));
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
  if (office.glass) office.glass.visible = m === 'full'; // alpha in the transparent widget would show the desktop
  document.body.classList.toggle('full', m === 'full');
  renderer.setPixelRatio(m === 'full' ? Math.min(2, window.devicePixelRatio) : 1);
  rig.setMode(m);
  details.setMode(m);
  flyHint.hidden = true;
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

type Picked = { actor: string } | { staff: StaffId } | undefined;

/** The agent or staff member under the cursor (nearest wins). */
function pick(e: MouseEvent): Picked {
  rayFrom(e);
  const targets = [...actors.values()].flatMap((a) => a.pickables).concat([...staff.values()].flatMap((s) => s.pickables));
  const o = raycaster.intersectObjects(targets, false)[0]?.object;
  if (o?.userData.actorId) return { actor: o.userData.actorId };
  if (o?.userData.staffId) return { staff: o.userData.staffId };
  return undefined;
}

function setInteractive(on: boolean) {
  if (mode !== 'widget' || on === interactive) return;
  interactive = on;
  api.setInteractive(on);
}

// In widget mode the window ignores the mouse but Electron forwards moves, so hovering can be detected.
/** The badge row's buttons (mute) take clicks in the widget too. */
const overHud = (e: MouseEvent) => !!(e.target as Element | null)?.closest?.('#mute');

window.addEventListener('mousemove', (e) => {
  if (mode !== 'widget') return;
  const over = overDiorama(e) || overHud(e);
  setInteractive(over || dragging);
  details.cursorInside(true);
  if (over) rig.cursorEntered();
  else if (!dragging) rig.cursorLeft(performance.now()); // the idle check picks up the ease-back
});
document.addEventListener('mouseleave', () => {
  details.cursorInside(false);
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
    const p = pick(e);
    const id = p && 'actor' in p ? p.actor : undefined;
    const v = id ? lastSnapshot?.agents.find((a) => a.id === id) : undefined;
    if (id) {
      api.acknowledge(id);
      actors.get(id)?.nod();
    }
    if (v) details.open(v);
    else if (p && 'staff' in p) details.openStaff(p.staff);
    else details.close();
  }
  if (mode === 'widget' && !overDiorama(e)) {
    setInteractive(false);
    rig.cursorLeft(performance.now());
  }
});
canvas.addEventListener('dblclick', (e) => {
  const p = pick(e);
  if (p && 'actor' in p) api.focusTerminal(p.actor);
  else if (p?.staff === 'manager') api.openClaudeApp();
  else if (!p && mode === 'widget') api.setMode('full');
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
window.addEventListener('keyup', (e) => {
  if (rig.key(e.code, false)) wake();
});
window.addEventListener('blur', () => rig.releaseKeys());
window.addEventListener('keydown', (e) => {
  if (mode === 'full' && e.key === 'Tab') {
    e.preventDefault();
    rig.toggleFly();
    flyHint.hidden = !rig.fly;
    wake();
    return;
  }
  if (rig.key(e.code, true)) {
    e.preventDefault();
    wake();
  }
  if (e.key === 'Escape') {
    if (details.id) details.close();
    else if (mode === 'full') api.setMode('widget');
  }
  if (e.key === 'F11') {
    e.preventDefault();
    api.toggleFullscreen();
  }
});
const flyHint = document.getElementById('fly')!;

// Mute (decided 2026-12-03): sounds on by default; the setting lives in main and persists.
const muteBtn = document.getElementById('mute') as HTMLButtonElement;
let soundsOn = true;
api.onSettings((s) => {
  soundsOn = s.sounds;
  setMuted(!s.sounds);
  muteBtn.textContent = s.sounds ? '🔊' : '🔇';
  muteBtn.title = s.sounds ? 'Mute sounds' : 'Unmute sounds';
  muteBtn.classList.toggle('off', !s.sounds);
});
muteBtn.addEventListener('click', () => api.setSounds(!soundsOn));
document.getElementById('back')!.addEventListener('click', () => api.setMode('widget'));

// ---------------------------------------------------------------- loop

let last = performance.now();
const clock0 = performance.now();

/** Something outside the actors changed (snapshot, resize, input): draw at least one frame. */
let dirty = true;
const IDLE_CHECK_MS = 250;

// Widget mode is paced by a timer, not requestAnimationFrame: rAF wakes at the monitor's refresh rate
// (often 144 Hz) even when frames are skipped. Nothing moving = nothing drawn.
const reported = new Set<string>();

function frame() {
  let motion: Motion = Motion.Still;
  try {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const t = (now - clock0) / 1000;
    for (const [id, a] of actors) {
      motion = Math.max(motion, a.tick(dt, t)) as Motion;
      if (a.gone) {
        scene.remove(a.group);
        a.dispose();
        actors.delete(id);
        dirty = true;
      }
    }
    if (fx) motion = Math.max(motion, fx.tick(dt, actors.values(), now)) as Motion;
    // Staff idle forever. In an empty widget nobody is watching closely: keep their pose, draw nothing.
    const watched = mode === 'full' || actors.size > 0 || interactive === true || details.id !== undefined;
    for (const s of staff.values()) {
      const m = s.tick(dt);
      if (watched) motion = Math.max(motion, m) as Motion;
    }
    if (rig.update(dt, now)) motion = Motion.Active;
    if ((motion !== Motion.Still || dirty) && !contextLost) {
      renderer.render(scene, rig.camera);
      dirty = false;
      placeDetails();
    }
  } catch (err) {
    // A throwing frame must not end the loop (the widget would freeze for good). Log each error once.
    const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
    if (!reported.has(msg)) {
      reported.add(msg);
      console.error('[frame]', msg);
    }
  } finally {
    schedule(motion);
  }
}

const headPos = new THREE.Vector3();
/** Keep the widget card over its agent's head. */
function placeDetails() {
  const id = details.id;
  const a = id?.startsWith('staff:') ? staff.get(id.slice(6) as StaffId) : id ? actors.get(id) : undefined;
  if (!a) return details.place(null);
  headPos.copy(a.group.position);
  headPos.y += (id?.startsWith('staff:') ? 1.3 : 1.55) * a.group.scale.y; // staff are seated
  headPos.project(rig.camera);
  const visible = headPos.z < 1 && Math.abs(headPos.x) <= 1.1 && Math.abs(headPos.y) <= 1.1;
  details.place(visible ? { x: ((headPos.x + 1) / 2) * window.innerWidth, y: ((1 - headPos.y) / 2) * window.innerHeight } : null);
}

// GPU context loss (driver reset, GPU memory pressure, another app hogging the GPU) blanks the canvas.
// Ask for it back; three.js re-uploads everything on restore. If it never comes back, reload the page:
// main re-sends mode and snapshot on 'ready', so nothing is lost.
let contextLost = false;
let reloadTimer: ReturnType<typeof setTimeout> | undefined;
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  contextLost = true;
  console.error('[gl] WebGL context lost');
  reloadTimer = setTimeout(() => location.reload(), 3000);
});
canvas.addEventListener('webglcontextrestored', () => {
  contextLost = false;
  clearTimeout(reloadTimer);
  console.error('[gl] WebGL context restored');
  dirty = true;
  restart();
});

// Exactly one pending frame at a time: a timer (widget, or idle) or an animation frame (full mode, moving).
let timer: ReturnType<typeof setTimeout> | undefined;
let raf: number | undefined;
let idle = false;

function schedule(motion: Motion) {
  idle = motion === Motion.Still;
  timer = raf = undefined;
  if (document.hidden) return; // resumed by visibilitychange
  if (mode === 'full' && motion === Motion.Active) raf = requestAnimationFrame(() => frame());
  else timer = setTimeout(frame, motion === Motion.Active ? 1000 / FPS[mode] : motion === Motion.Ambient ? 1000 / AMBIENT_FPS[mode] : IDLE_CHECK_MS);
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

// Dev capture hooks in main: __look pins the camera, __details opens a card, __debug reports state.
(window as unknown as { __details: (id: string) => void }).__details = (id) => {
  if (id.startsWith('staff:')) return details.openStaff(id.slice(6) as StaffId);
  const v = lastSnapshot?.agents.find((a) => a.id === id);
  if (v) details.open(v);
};
(window as unknown as { __look: (e: number[], t: number[]) => void }).__look = (e, t) => {
  rig.pin(e, t);
  wake();
};
(window as unknown as { __debug: () => unknown }).__debug = () => ({
  w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio,
  cam: rig.camera.position.toArray().map((n) => +n.toFixed(2)), aspect: rig.camera.aspect, fov: rig.camera.fov,
  actors: [...actors.values()].map((a) => a.debug()),
});

loadAssets()
  .then((a) => {
    assets = a;
    scene.remove(office.root);
    office = buildModelOffice(a);
    scene.add(office.root);
    for (const actor of actors.values()) actor.useModel(a);
    for (const s of staff.values()) s.useModel(a);
    fx = new OfficeFx(office, a, () => playSound('bell'));
    if (office.glass) office.glass.visible = mode === 'full';
    if (lastSnapshot) updateDesks(lastSnapshot.agents);
    wake();
  })
  .catch((err) => console.error('[assets] load failed, keeping the grey box:', err instanceof Error ? err.message : String(err)));

setMode('widget');
api.onMode(setMode);
api.onSnapshot(apply);
frame();
