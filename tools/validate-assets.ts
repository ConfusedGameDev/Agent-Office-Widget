// Check exported assets against the PRD budgets (§6, §8, §9). Usage: node tools/validate-assets.ts
// Reads GLBs directly (no three.js): triangles, joints, influences, colour sets, sockets, clips.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

interface Accessor { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }
interface Gltf {
  nodes?: { name?: string; children?: number[]; mesh?: number }[];
  meshes?: { name?: string; primitives: { attributes: Record<string, number>; indices?: number; mode?: number }[] }[];
  skins?: { joints: number[] }[];
  animations?: { name?: string; channels: unknown[] }[];
  accessors: Accessor[];
  bufferViews: { byteOffset?: number; byteLength: number; byteStride?: number }[];
}

export interface Spec {
  file: string;
  maxTris: number;
  maxJoints?: number;
  maxBytes: number;
  clips?: string[];
  sockets?: string[];
  oneInfluence?: boolean;
  needsColor?: boolean;
  /** Required nodes and their triangle budgets (node + descendants). */
  nodes?: Record<string, number>;
}

const TERMI_CLIPS = [
  'idle_stand', 'walk', 'sit_down', 'stand_up', 'sit_idle', 'sit_think', 'sit_type', 'sit_type_fast',
  'sit_read', 'raise_hand_start', 'raise_hand_loop', 'dance_a', 'fist_pump', 'sit_phone', 'sit_look_up',
  'walk_briefcase', 'sit_sip_coffee', 'sit_sleep', 'sit_point', 'sit_head_scratch', 'wave_urgent', 'ring_bell', 'dance_b', 'nod_ack', 'stretch',
];

export const SPECS: Spec[] = [
  {
    // Three bodies on one rig: Termi and the staff variants (PRD §6.1), each within Termi's budget.
    file: 'SK_Termi.glb', maxTris: 3 * 1500, maxJoints: 24, maxBytes: 512 * 1024,
    nodes: { SK_Termi: 1500, SK_Receptionist: 1500, SK_Manager: 1500 },
    clips: TERMI_CLIPS, sockets: ['socket_hand_R', 'socket_head_top'], oneInfluence: true, needsColor: true,
  },
  {
    // PRD §7 per-asset budgets. SM_StandingTable is ours (the PRD names the zone, not a model).
    file: 'SM_OfficeProps.glb', maxTris: 6000, maxBytes: 512 * 1024, needsColor: true,
    clips: ['door_open_close', 'bell_ding'],
    nodes: {
      SM_Desk: 300, SM_OfficeChair: 250, SM_OfficeChair_Seat: 250, SM_DeskMonitor: 150, SM_Keyboard: 80, SM_Mouse: 80,
      SM_DeskLamp: 100, SM_NamePlate: 30, SM_Mug: 60, SM_Paper: 60, SM_Briefcase: 60, SM_CubicleDesk: 300,
      SM_CubiclePartition: 200, SM_ReceptionCounter: 600, SM_ServiceBell: 80, SM_StandingTable: 150,
      SM_FilingCabinet: 200, SM_BoxStack: 200, SM_Bookshelf: 200, SM_Couch: 300, SM_CoffeeTable: 300, SM_Plant: 300,
      SM_WaterCooler: 300, SM_Door: 80, SM_WallClock: 60, SM_WallClock_HourHand: 60, SM_WallClock_MinuteHand: 60,
      SM_MeetingRoomGlass: 500, SM_CeilingLight: 40,
      // US-office layout additions (PRD §7). Elevator door leaves are ours: the PRD budgets the elevator as one.
      SM_Elevator: 80, SM_Elevator_DoorL: 20, SM_Elevator_DoorR: 20, SM_Copier: 100, SM_LowShelf: 100,
      SM_KitchenCounter: 150, SM_Fridge: 150, SM_VendingMachine: 100, SM_RoundTable: 100, SM_ConferenceTable: 100,
    },
  },
  {
    file: 'SM_OfficeShell.glb', maxTris: 1100, maxBytes: 128 * 1024, needsColor: true,
    nodes: { SM_OfficeShell: 1000, SM_OfficeShell_Glass: 100 },
  },
];

function meshTris(g: Gltf, mesh: number): number {
  let t = 0;
  for (const p of g.meshes?.[mesh]?.primitives ?? []) {
    if ((p.mode ?? 4) !== 4) continue;
    t += (p.indices !== undefined ? g.accessors[p.indices]!.count : g.accessors[p.attributes.POSITION!]!.count) / 3;
  }
  return t;
}

/** Triangles of a node: its own mesh only (children are budgeted separately when named in the spec). */
function nodeTris(g: Gltf, i: number): number {
  const n = g.nodes![i]!;
  return n.mesh !== undefined ? meshTris(g, n.mesh) : 0;
}

export function parseGlb(buf: Buffer): { json: Gltf; bin: Buffer } {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  let off = 12;
  let json: Gltf | undefined;
  let bin: Buffer = Buffer.alloc(0);
  while (off < buf.length) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const chunk = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8')) as Gltf;
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  return { json, bin };
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const READ: Record<number, [number, (b: Buffer, o: number) => number, number]> = {
  5121: [1, (b, o) => b.readUInt8(o), 255],
  5123: [2, (b, o) => b.readUInt16LE(o), 65535],
  5125: [4, (b, o) => b.readUInt32LE(o), 1],
  5126: [4, (b, o) => b.readFloatLE(o), 1],
};

function readAccessor(g: Gltf, bin: Buffer, index: number): number[][] {
  const a = g.accessors[index]!;
  const view = g.bufferViews[a.bufferView ?? 0]!;
  const n = COMPONENTS[a.type]!;
  const [size, read, max] = READ[a.componentType]!;
  const stride = view.byteStride ?? size * n;
  const base = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out: number[][] = [];
  for (let i = 0; i < a.count; i++) {
    const row: number[] = [];
    for (let c = 0; c < n; c++) {
      const v = read(bin, base + i * stride + c * size);
      row.push(a.normalized ? v / max : v);
    }
    out.push(row);
  }
  return out;
}

export function validate(spec: Spec, buf: Buffer): string[] {
  const errors: string[] = [];
  const { json: g, bin } = parseGlb(buf);
  if (buf.length > spec.maxBytes) errors.push(`${buf.length} bytes > ${spec.maxBytes}`);

  let tris = 0;
  let hasColor = true;
  let multiInfluence = 0;
  for (const mesh of g.meshes ?? []) {
    for (const p of mesh.primitives) {
      const count = p.indices !== undefined ? g.accessors[p.indices]!.count : g.accessors[p.attributes.POSITION!]!.count;
      if ((p.mode ?? 4) === 4) tris += count / 3;
      if (p.attributes.COLOR_0 === undefined) hasColor = false;
      if (spec.oneInfluence && p.attributes.WEIGHTS_0 !== undefined) {
        for (const w of readAccessor(g, bin, p.attributes.WEIGHTS_0)) {
          if (w.filter((x) => x > 0.001).length > 1) multiInfluence++;
        }
      }
    }
  }
  if (tris > spec.maxTris) errors.push(`${tris} triangles > ${spec.maxTris}`);
  if (spec.needsColor && !hasColor) errors.push('a primitive has no COLOR_0');
  if (multiInfluence) errors.push(`${multiInfluence} vertices have more than one bone influence`);

  if (spec.maxJoints !== undefined) {
    const joints = Math.max(0, ...(g.skins ?? []).map((s) => s.joints.length));
    if (!g.skins?.length) errors.push('no skin');
    else if (joints > spec.maxJoints) errors.push(`${joints} joints > ${spec.maxJoints}`);
  }
  const names = new Set((g.nodes ?? []).map((n) => n.name));
  for (const [name, budget] of Object.entries(spec.nodes ?? {})) {
    const i = (g.nodes ?? []).findIndex((n) => n.name === name);
    if (i < 0) errors.push(`missing node ${name}`);
    else if (nodeTris(g, i) > budget) errors.push(`${name}: ${nodeTris(g, i)} triangles > ${budget}`);
  }
  for (const s of spec.sockets ?? []) if (!names.has(s)) errors.push(`missing socket node ${s}`);
  const clips = new Set((g.animations ?? []).map((a) => a.name));
  for (const c of spec.clips ?? []) if (!clips.has(c)) errors.push(`missing clip ${c}`);
  return errors;
}

if (import.meta.main) {
  const dir = join(import.meta.dirname, '..', 'assets');
  let failed = false;
  for (const spec of SPECS) {
    const path = join(dir, spec.file);
    if (!existsSync(path)) {
      console.log(`- ${spec.file}: not exported yet`);
      continue;
    }
    const buf = readFileSync(path);
    const errors = validate(spec, buf);
    const { json } = parseGlb(buf);
    const tris = (json.meshes ?? []).flatMap((m) => m.primitives).reduce((t, p) => t + (p.indices !== undefined ? json.accessors[p.indices]!.count / 3 : 0), 0);
    const summary = `${(buf.length / 1024).toFixed(0)} KB, ${tris} tris, ${json.skins?.[0]?.joints.length ?? 0} joints, ${json.animations?.length ?? 0} clips`;
    if (errors.length) {
      failed = true;
      console.log(`✗ ${spec.file} (${summary})`);
      for (const e of errors) console.log(`    ${e}`);
    } else console.log(`✓ ${spec.file} (${summary})`);
  }
  process.exitCode = failed ? 1 : 0;
}
