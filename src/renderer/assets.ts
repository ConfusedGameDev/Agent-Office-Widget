// Loads the M3 models (assets/*.glb via the office:// protocol, see src/electron/main.ts).
// Materials become flat Lambert: the PSX look (PRD §6) and much cheaper per pixel than the glTF
// loader's PBR materials, which matters for a widget that is always on screen.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { prepareAsset } from './assetMaterials.ts';

export interface Assets {
  termi: GLTF;
  props: GLTF;
  shell: GLTF;
  /** A prop library node by name (SM_...), at the origin. Clone before use. */
  prop(name: string): THREE.Object3D | undefined;
}

const BASE = 'office://assets/';

function toLambert(m: THREE.Material): THREE.Material {
  const s = m as THREE.MeshStandardMaterial;
  if (!s.isMeshStandardMaterial) return m;
  const l = new THREE.MeshLambertMaterial({
    name: s.name,
    color: s.color,
    map: s.map,
    emissive: s.emissive,
    emissiveMap: s.emissiveMap,
    emissiveIntensity: s.emissiveIntensity,
    vertexColors: s.vertexColors,
    transparent: s.transparent,
    opacity: s.opacity,
    side: s.side,
    alphaTest: s.alphaTest,
    flatShading: true,
  });
  s.dispose();
  return l;
}

function convert(root: THREE.Object3D) {
  const done = new Map<THREE.Material, THREE.Material>();
  const swap = (m: THREE.Material) => done.get(m) ?? done.set(m, toLambert(m)).get(m)!;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  prepareAsset(root);
}

export async function loadAssets(base = BASE): Promise<Assets> {
  const loader = new GLTFLoader();
  const [termi, props, shell] = await Promise.all(['SK_Termi.glb', 'SM_OfficeProps.glb', 'SM_OfficeShell.glb'].map((f) => loader.loadAsync(base + f)));
  for (const g of [termi, props, shell]) convert(g.scene);
  const byName = new Map(props.scene.children.map((c) => [c.name, c]));
  return { termi, props, shell, prop: (name) => byName.get(name) };
}
