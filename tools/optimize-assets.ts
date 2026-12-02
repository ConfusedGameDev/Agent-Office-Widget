// Optimise Blender's raw exports (art/export/*.glb) into assets/ (PRD §9 step 9), then write
// assets/assets.manifest.json. Usage: node tools/optimize-assets.ts
import { readdirSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, resample } from '@gltf-transform/functions';

const root = join(import.meta.dirname, '..');
const rawDir = join(root, 'art', 'export');
const outDir = join(root, 'assets');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

interface ManifestEntry {
  file: string;
  nodes: string[];
  clips: Record<string, { seconds: number }>;
  sockets: string[];
}
const manifest: Record<string, ManifestEntry> = {};

for (const file of readdirSync(rawDir).filter((f) => f.endsWith('.glb')).sort()) {
  const doc = await io.read(join(rawDir, file));
  // Blender samples every frame; resample drops keys that linear interpolation reproduces.
  // Quantize keeps colours as normalised bytes and positions as 16-bit, fine at this scale.
  await doc.transform(dedup(), resample(), prune({ keepAttributes: true, keepLeaves: true }) /* sockets are empty leaf nodes */, quantize({ quantizeColor: 8 }));
  const out = join(outDir, file);
  await io.write(out, doc);

  const r = doc.getRoot();
  const nodes = r.listNodes().map((n) => n.getName()).filter(Boolean);
  const clips: ManifestEntry['clips'] = {};
  for (const a of r.listAnimations()) {
    let end = 0;
    for (const s of a.listSamplers()) {
      const input = s.getInput();
      if (input) end = Math.max(end, input.getMax([0])[0] ?? 0);
    }
    clips[a.getName()] = { seconds: Math.round(end * 1000) / 1000 };
  }
  manifest[file.replace(/\.glb$/, '')] = { file, nodes, clips, sockets: nodes.filter((n) => n.startsWith('socket_')) };
  const before = statSync(join(rawDir, file)).size;
  const after = statSync(out).size;
  console.log(`${file}: ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB`);
}

writeFileSync(join(outDir, 'assets.manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('wrote assets/assets.manifest.json');
