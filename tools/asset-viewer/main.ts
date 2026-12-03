// Asset viewer (M3 milestone H): every GLB in assets/, every clip, tints, Termi's faces, and the whole
// office placed from src/renderer/layout.ts with the real models. Run: npm run assets:view
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { DESK_COLOURS } from '../../src/core/desks.ts';
import { applyTint, FACES, prepareAsset, setFace, makeTintable, type Face } from '../../src/renderer/assetMaterials.ts';
import { deskSeat, cubicleSeat, breakSpot, managerSeat, PLACEMENTS, receptionistSeat } from '../../src/renderer/layout.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------------------------------------------------------- scene

const canvas = $<HTMLCanvasElement>('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new THREE.Scene();
scene.background = new THREE.Color('#2a2e35');
scene.add(new THREE.HemisphereLight('#fffaf0', '#7d776c', 1.9));
const sun = new THREE.DirectionalLight('#ffffff', 1.4);
sun.position.set(4, 10, 6);
scene.add(sun);
const grid = new THREE.GridHelper(20, 20, '#3a3f48', '#30353e');
scene.add(grid);
const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 200);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

function resize() {
  const { clientWidth: w, clientHeight: h } = canvas.parentElement!;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

function frame(obj: THREE.Object3D, pitch = 0.35) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3()).length();
  const centre = box.getCenter(new THREE.Vector3());
  const dist = size / (2 * Math.tan((camera.fov * Math.PI) / 360)) * 1.25;
  camera.position.copy(centre).add(new THREE.Vector3(0.35, pitch, 1).normalize().multiplyScalar(dist));
  controls.target.copy(centre);
  camera.near = dist / 100;
  camera.far = dist * 10;
  camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------- assets

const loader = new GLTFLoader();
const load = (file: string) => loader.loadAsync(file);
const [termi, props, shell] = await Promise.all([load('SK_Termi.glb'), load('SM_OfficeProps.glb'), load('SM_OfficeShell.glb')]);
for (const g of [termi, props, shell]) prepareAsset(g.scene);
const propNode = (name: string) => props.scene.getObjectByName(name);
const propNames = props.scene.children.map((c) => c.name).filter((n) => n.startsWith('SM_')).sort();

function tris(root: THREE.Object3D) {
  let t = 0;
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry;
    if ((o as THREE.Mesh).isMesh && g) t += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return t;
}

/** Set the tint uniform on every tint-aware material under root (shared materials: affects the asset). */
function setTint(root: THREE.Object3D, colour: string) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) makeTintable(m)?.value.set(colour);
  });
}

// ---------------------------------------------------------------- views

interface View {
  root: THREE.Object3D;
  clips: THREE.AnimationClip[];
  mixer: THREE.AnimationMixer;
  extraMixers: THREE.AnimationMixer[];
  faces: boolean;
}

let view: View | undefined;
let tint = DESK_COLOURS[0];
let face: Face = 'neutral';
let current: THREE.AnimationAction | undefined;

const BODIES = ['SK_Termi', 'SK_Receptionist', 'SK_Manager'];
/** SK_Termi.glb holds three bodies on one rig (PRD §6.1): show one. */
function showBody(root: THREE.Object3D, body: string) {
  root.traverse((o) => {
    if (BODIES.includes(o.name)) o.visible = o.name === body;
  });
}

function termiView(body = 'SK_Termi'): View {
  const root = termi.scene;
  showBody(root, body);
  return { root, clips: termi.animations, mixer: new THREE.AnimationMixer(root), extraMixers: [], faces: true };
}

function propView(name: string): View {
  const root = new THREE.Group();
  root.add(propNode(name)!.clone(true));
  const names = new Set<string>();
  root.traverse((o) => names.add(o.name));
  const clips = props.animations.filter((c) => c.tracks.some((t) => names.has(t.name.split('.')[0])));
  return { root, clips, mixer: new THREE.AnimationMixer(root), extraMixers: [], faces: false };
}

/** The whole office from layout.ts with real models, plus Termis seated, in the annex and on break. */
function officeView(): View {
  const root = new THREE.Group();
  root.add(shell.scene.clone(true));
  for (const p of PLACEMENTS) {
    const src = propNode(p.prop);
    if (!src) continue;
    const o = src.clone(true);
    o.position.set(p.x, p.y ?? 0, p.z);
    o.rotation.set(0, ((p.rot ?? 0) * Math.PI) / 180, 0);
    if (p.tint) applyTint(o, p.tint);
    root.add(o);
  }
  const extraMixers: THREE.AnimationMixer[] = [];
  const clip = (n: string) => termi.animations.find((c) => c.name === n);
  const crew: [THREE.Vector3Like & { face: number }, string, string, number][] = [
    [{ ...deskSeat(0), y: 0 }, 'sit_type', DESK_COLOURS[0], 1],
    [{ ...deskSeat(1), y: 0 }, 'sit_think', DESK_COLOURS[1], 1],
    [{ ...deskSeat(3), y: 0 }, 'raise_hand_loop', DESK_COLOURS[2], 1],
    [{ ...deskSeat(4), y: 0 }, 'dance_a', DESK_COLOURS[3], 1],
    [{ ...cubicleSeat(0), y: 0 }, 'sit_read', DESK_COLOURS[1], 0.75],
    [{ ...breakSpot(0), y: 0 }, 'idle_stand', DESK_COLOURS[4], 1],
    [{ ...breakSpot(3), y: 0 }, 'idle_stand', DESK_COLOURS[5], 1],
    [{ ...receptionistSeat, y: 0 }, 'sit_type', 'SK_Receptionist', 1],
    [{ ...managerSeat, y: 0 }, 'sit_read', 'SK_Manager', 1],
  ];
  for (const [spot, clipName, colour, scale] of crew) {
    const t = SkeletonUtils.clone(termi.scene);
    showBody(t, colour.startsWith('SK_') ? colour : 'SK_Termi');
    if (!colour.startsWith('SK_')) applyTint(t, colour);
    t.position.set(spot.x, 0, spot.z);
    t.rotation.y = spot.face;
    t.scale.setScalar(scale);
    const m = new THREE.AnimationMixer(t);
    const c = clip(clipName);
    if (c) m.clipAction(c).play();
    extraMixers.push(m);
    root.add(t);
  }
  return { root, clips: [], mixer: new THREE.AnimationMixer(root), extraMixers, faces: false };
}

function show(name: string) {
  if (view) scene.remove(view.root);
  current = undefined;
  view = BODIES.includes(name) ? termiView(name) : name === 'office' ? officeView() : propView(name);
  scene.add(view.root);
  grid.visible = name !== 'office';
  frame(view.root, name === 'office' ? 0.9 : 0.35);
  if (name !== 'office') setTint(view.root, tint);
  setFace(termi.scene, face);
  buildClips();
  $('faces').style.display = $('faces-title').style.display = view.faces ? '' : 'none';
  updateSockets();
  info(name);
  // Start on the first loop-ish clip so there is motion right away.
  const first = view.clips.find((c) => c.name.startsWith('idle')) ?? view.clips[0];
  if (first && BODIES.includes(name)) play(first);
}

function play(clip: THREE.AnimationClip) {
  if (!view) return;
  const next = view.mixer.clipAction(clip);
  next.reset().play();
  if (current && current !== next) current.crossFadeTo(next, 0.2, false);
  current = next;
  for (const b of $('clips').querySelectorAll('button')) b.classList.toggle('on', b.textContent === clip.name);
}

// ---------------------------------------------------------------- UI

function button(parent: HTMLElement, text: string, onClick: () => void, title = '') {
  const b = document.createElement('button');
  b.textContent = text;
  b.title = title;
  b.onclick = onClick;
  parent.append(b);
  return b;
}

function buildClips() {
  const el = $('clips');
  el.replaceChildren();
  if (!view?.clips.length) el.textContent = view?.extraMixers.length ? 'playing a mix of clips' : 'no clips';
  for (const c of view?.clips ?? []) button(el, c.name, () => play(c), `${c.duration.toFixed(2)} s`);
}

const sockets: THREE.AxesHelper[] = [];
function updateSockets() {
  for (const s of sockets.splice(0)) s.removeFromParent();
  if (!$<HTMLInputElement>('sockets').checked || !view) return;
  view.root.traverse((o) => {
    if (o.name.startsWith('socket_')) {
      const a = new THREE.AxesHelper(0.12);
      (a.material as THREE.Material).depthTest = false;
      a.renderOrder = 10;
      o.add(a);
      sockets.push(a);
    }
  });
}

function info(name: string) {
  if (!view) return;
  let nodes = 0;
  view.root.traverse(() => nodes++);
  const lines = [`${name}`, `${Math.round(tris(view.root)).toLocaleString()} triangles`, `${nodes} nodes`];
  if (view.clips.length) lines.push(`${view.clips.length} clips: ${view.clips.map((c) => `${c.name} ${c.duration.toFixed(2)}s`).join(', ')}`);
  $('info').textContent = lines.join('\n');
}

const select = $<HTMLSelectElement>('model');
for (const [value, label] of [['SK_Termi', 'Termi'], ['SK_Receptionist', 'Receptionist'], ['SK_Manager', 'Manager'], ['office', 'Office (layout.ts + models)'], ...propNames.map((n) => [n, n])]) {
  select.add(new Option(label, value));
}
select.onchange = () => show(select.value);
$<HTMLInputElement>('sockets').onchange = updateSockets;

for (const c of DESK_COLOURS) {
  const b = button($('tints'), '', () => {
    tint = c;
    if (view && select.value !== 'office') setTint(view.root, c);
    for (const x of $('tints').children) x.classList.toggle('on', x === b);
  }, c);
  b.className = 'swatch';
  b.style.background = c;
}
($('tints').firstElementChild as HTMLElement).classList.add('on');

for (const f of FACES) {
  const b = button($('faces'), f, () => {
    face = f;
    setFace(termi.scene, f);
    for (const x of $('faces').children) x.classList.toggle('on', x === b);
  });
  if (f === face) b.classList.add('on');
}

// ---------------------------------------------------------------- loop

const clock = new THREE.Timer();
renderer.setAnimationLoop(() => {
  const dt = (clock.update(), clock.getDelta()) * ($<HTMLInputElement>('slow').checked ? 0.5 : 1);
  view?.mixer.update(dt);
  for (const m of view?.extraMixers ?? []) m.update(dt);
  controls.update();
  renderer.render(scene, camera);
});

resize();
show(new URLSearchParams(location.search).get('view') ?? 'SK_Termi');
(window as unknown as { viewer: unknown }).viewer = {
  /** PNG data URL of the 3D view (renders first, so the buffer is current). */
  snapshot: () => (renderer.render(scene, camera), canvas.toDataURL('image/png')),
  look: (eye: number[], target: number[]) => {
    camera.position.fromArray(eye);
    controls.target.fromArray(target);
    camera.near = 0.05;
    camera.updateProjectionMatrix();
    controls.update();
  },
  show, play: (n: string) => view && play(view.clips.find((c) => c.name === n)!), setFace: (f: Face) => setFace(termi.scene, f) };
