// Replay a hook log (spike/logs/*.jsonl) through the state engine and print every state change.
// Usage: node tools/replay.ts <log.jsonl> [--quiet]
import fs from 'node:fs';
import { StateEngine } from '../src/core/engine.ts';
import { normalizeHook } from '../src/core/normalize.ts';
import type { AgentState } from '../src/core/types.ts';

const file = process.argv[2];
const quiet = process.argv.includes('--quiet');
if (!file) {
  console.error('usage: node tools/replay.ts <log.jsonl> [--quiet]');
  process.exit(1);
}

const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const engine = new StateEngine();
const last = new Map<string, AgentState>();
const visits = new Map<string, Set<string>>();
const fmt = (t: number) => new Date(t).toTimeString().slice(0, 8);

function report(now: number) {
  for (const a of engine.snapshot(now).agents) {
    if (!visits.has(a.id)) visits.set(a.id, new Set());
    visits.get(a.id)!.add(a.state);
    if (last.get(a.id) === a.state) continue;
    last.set(a.id, a.state);
    if (!quiet) {
      const who = `${a.kind === 'subagent' ? '  └ ' : ''}${a.label}`.padEnd(26);
      console.log(`${fmt(now)} ${who} ${a.state.padEnd(11)} ${a.tool ?? ''}`);
    }
  }
}

let now = Date.parse(rows[0]._received);
for (const r of rows) {
  const t = Date.parse(r._received);
  for (; now < t; now += 250) if (engine.tick(now)) report(now);
  now = t;
  const ev = normalizeHook(r, t);
  if (ev) engine.ingest(ev, t);
  if (engine.tick(t)) report(t);
}
// Let timers run out (arrival debounce, fist pumps, walk-outs) without the 30-min staleness kicking in.
for (const end = now + 30_000; now < end; now += 250) if (engine.tick(now)) report(now);

const snap = engine.snapshot(now);
console.log(`\n${rows.length} events replayed. Still present after the log ends:`);
for (const a of snap.agents) {
  console.log(`  ${a.kind.padEnd(8)} ${a.label.padEnd(24)} ${a.state.padEnd(11)} desk ${a.deskId ?? '-'} cub ${a.cubicleId ?? '-'}  states seen: ${[...visits.get(a.id) ?? []].join(', ')}`);
}
console.log(`counts: ${JSON.stringify(snap.counts)}`);
