// Materials for the Blender assets (PRD §6, §9). Shared by the widget and tools/asset-viewer.
//
// Vertex colours (COLOR_0) carry the base palette; their ALPHA is the session-tint mask (tie, screen
// trim, antenna ball, chair seat, vending machine body). three.js would treat that alpha as opacity,
// which in the transparent widget window punches holes to the desktop, so the colour chunk is replaced:
// rgb is multiplied by the tint where alpha = 1, and alpha is ignored.
import * as THREE from 'three';

const TINTED = Symbol('tinted');

type Tintable = THREE.Material & { [TINTED]?: { value: THREE.Color }; vertexColors: boolean };

/** Make a vertex-coloured material tint-aware (idempotent). Returns the tint uniform. */
export function makeTintable(m: THREE.Material): { value: THREE.Color } | undefined {
  const mat = m as Tintable;
  if (!mat.vertexColors) return undefined;
  if (mat[TINTED]) return mat[TINTED];
  const uTint = { value: new THREE.Color(1, 1, 1) };
  mat[TINTED] = uTint;
  mat.transparent = false;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTint = uTint;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTint;')
      .replace(
        '#include <color_fragment>',
        '#if defined( USE_COLOR_ALPHA )\n  diffuseColor.rgb *= vColor.rgb * mix( vec3( 1.0 ), uTint, vColor.a );\n#elif defined( USE_COLOR )\n  diffuseColor.rgb *= vColor;\n#endif',
      );
  };
  mat.customProgramCacheKey = () => 'tintable';
  mat.needsUpdate = true;
  return uTint;
}

/**
 * Give an object (and its children) its own tinted copies of the vertex-colour materials and set the tint.
 * Materials are cloned per call, so instances can carry different colours.
 */
export function applyTint(root: THREE.Object3D, colour: THREE.ColorRepresentation) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: THREE.Material) => {
      if (!(m as Tintable).vertexColors) return m;
      const c = m.clone();
      makeTintable(c)!.value.set(colour);
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
}

/** Make every vertex-colour material under root tint-aware with a neutral tint (shared, no cloning). */
export function prepareAsset(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      makeTintable(m);
      for (const key of ['map', 'emissiveMap'] as const) {
        const tex = (m as THREE.MeshStandardMaterial)[key];
        if (tex) {
          tex.magFilter = THREE.NearestFilter;
          tex.minFilter = THREE.NearestFilter;
          tex.generateMipmaps = false;
        }
      }
    }
  });
}

/** Termi's screen faces, in atlas order (4×4 cells, row-major from the texture's first row). PRD §6. */
export const FACES = [
  'neutral', 'blink', 'sleepy', 'thinking',
  'typing', 'reading', 'question', 'alert',
  'happy', 'error', 'sleeping', 'nod',
  'reading_b', 'focused', 'off', 'spare',
] as const;
export type Face = (typeof FACES)[number];

/** Show one face cell on Termi's screen. The screen UVs cover cell 0; other cells are an offset. */
export function setFace(root: THREE.Object3D, face: Face) {
  const i = FACES.indexOf(face);
  const offset = new THREE.Vector2((i % 4) * 0.25, Math.floor(i / 4) * 0.25);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const key of ['map', 'emissiveMap'] as const) {
        const tex = (m as THREE.MeshStandardMaterial)[key];
        if (tex) tex.offset.copy(offset);
      }
    }
  });
}
