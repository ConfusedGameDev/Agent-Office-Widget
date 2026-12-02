// M0 spike: summarise the logged hook payloads to answer the PRD's open questions.
// Usage: node spike/analyze.mjs [logfile...]   (default: every spike/logs/*.jsonl)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : fs.readdirSync(path.join(here, 'logs')).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(here, 'logs', f));

const rows = files.flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
const TOOL_EVENTS = new Set(['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest']);

const byEvent = new Map();
for (const r of rows) {
  const ev = r.hook_event_name ?? '(none)';
  if (!byEvent.has(ev)) byEvent.set(ev, { count: 0, keys: new Map(), withAgent: 0, values: new Map() });
  const e = byEvent.get(ev);
  e.count++;
  for (const k of Object.keys(r)) if (!k.startsWith('_')) e.keys.set(k, (e.keys.get(k) ?? 0) + 1);
  if (r.agent_id) e.withAgent++;
  const v = r.tool_name ?? r.notification_type ?? r.source ?? r.reason ?? r.agent_type;
  if (v !== undefined) e.values.set(v, (e.values.get(v) ?? 0) + 1);
}

const sessions = new Set(rows.map((r) => r.session_id));
const agents = new Set(rows.filter((r) => r.agent_id).map((r) => r.agent_id));
console.log(`${rows.length} events, ${sessions.size} sessions, ${agents.size} sub-agents, from ${files.length} file(s)\n`);

for (const [ev, e] of [...byEvent].sort((a, b) => b[1].count - a[1].count)) {
  console.log(`## ${ev}  x${e.count}${e.withAgent ? `  (with agent_id: ${e.withAgent})` : ''}`);
  console.log('   fields: ' + [...e.keys].map(([k, n]) => (n === e.count ? k : `${k}(${n})`)).join(', '));
  if (e.values.size) console.log('   values: ' + [...e.values].map(([v, n]) => `${v}=${n}`).join(', '));
}

// PRD questions
console.log('\n## Checks');
const subStarts = rows.filter((r) => r.hook_event_name === 'SubagentStart').map((r) => r.agent_id);
const toolInSub = rows.filter((r) => TOOL_EVENTS.has(r.hook_event_name) && subStarts.includes(r.agent_id));
console.log(`- sub-agent tool events carrying a known agent_id: ${toolInSub.length} (sub-agents started: ${subStarts.length})`);
const notif = rows.filter((r) => r.hook_event_name === 'Notification').map((r) => r.notification_type);
console.log(`- notification_type seen: ${[...new Set(notif)].join(', ') || 'none'}`);
const stops = rows.filter((r) => r.hook_event_name === 'Stop');
const q = stops.filter((r) => /\?\s*$/.test(String(r.last_assistant_message ?? '').trim()));
console.log(`- Stop events: ${stops.length}; with last_assistant_message: ${stops.filter((r) => r.last_assistant_message != null).length}; ending in "?": ${q.length}`);
for (const r of q) console.log(`    ? ...${String(r.last_assistant_message).trim().slice(-100).replace(/\s+/g, ' ')}`);

// Async command hooks run in parallel: check ordering by arrival.
const seenPre = new Set(); let outOfOrder = 0, paired = 0;
for (const r of rows) {
  if (r.hook_event_name === 'PreToolUse') seenPre.add(r.tool_use_id);
  if (r.hook_event_name === 'PostToolUse' || r.hook_event_name === 'PostToolUseFailure') {
    paired++; if (!seenPre.has(r.tool_use_id)) outOfOrder++;
  }
}
console.log(`- Post-tool events arriving before their PreToolUse: ${outOfOrder} of ${paired}`);
