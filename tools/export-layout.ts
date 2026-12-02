// Writes src/renderer/layout.ts as art/layout.json, the input of art/blender/scripts/build_layout.py,
// so the Blender office (shell export + preview) is always laid out exactly like the renderer's.
// Usage: npm run layout:export
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DESKS, FLOORS, FOOTPRINTS, LOW_WALL, PLACEMENTS, WALLS, WALL_HEIGHT, WALL_T } from '../src/renderer/layout.ts';

const out = fileURLToPath(new URL('../art/layout.json', import.meta.url));
const round = (_k: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
const data = {
  note: 'Generated from src/renderer/layout.ts by tools/export-layout.ts. Renderer frame: x right, z towards the camera, rot = degrees about +y. Blender = (x, -z), rotZ = rot.',
  wallHeight: WALL_HEIGHT,
  lowWall: LOW_WALL,
  wallThickness: WALL_T,
  floors: FLOORS,
  walls: WALLS,
  footprints: FOOTPRINTS,
  placements: PLACEMENTS,
  desks: DESKS,
};
writeFileSync(out, JSON.stringify(data, round, 1) + '\n');
console.log(`wrote ${out}: ${PLACEMENTS.length} placements, ${WALLS.length} walls`);
