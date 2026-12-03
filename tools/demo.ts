// Post a fake office scenario to a running engine/widget: one session per state worth seeing.
// Usage: node tools/demo.ts [port] [escalate] [usage[=pct]]   (default 47800; use a spare port, e.g. AGENT_OFFICE_PORT=47801, to keep real sessions out)
const port = Number(process.argv[2] ?? 47800);
const url = `http://127.0.0.1:${port}/hook`;

async function post(session: string, cwd: string, hook_event_name: string, fields: Record<string, unknown> = {}) {
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id: session, cwd, hook_event_name, ...fields }),
  });
}

const sessions = [
  { id: 'demo-ask', cwd: 'C:/Demo/NeedsYou' },
  { id: 'demo-done', cwd: 'C:/Demo/Finished' },
  { id: 'demo-busy', cwd: 'C:/Demo/Busy' },
  { id: 'demo-think', cwd: 'C:/Demo/Thinking' },
];

for (const s of sessions) {
  await post(s.id, s.cwd, 'SessionStart', { source: 'resume' });
  await post(s.id, s.cwd, 'UserPromptSubmit', { prompt: `demo task for ${s.cwd}` });
}

const [ask, done, busy] = sessions;
await post(ask.id, ask.cwd, 'PreToolUse', { tool_name: 'Bash', tool_use_id: 'd1', tool_input: { command: 'git push' } });
await post(ask.id, ask.cwd, 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'git push' } });
await post(done.id, done.cwd, 'Stop', { last_assistant_message: 'All done.' });
await post(busy.id, busy.cwd, 'PreToolUse', { tool_name: 'Agent', tool_use_id: 'd2', tool_input: {} });
for (const [i, type] of ['Explore', 'general-purpose'].entries()) {
  await post(busy.id, busy.cwd, 'SubagentStart', { agent_id: `demo-sub-${i}`, agent_type: type });
  await post(busy.id, busy.cwd, 'PreToolUse', { agent_id: `demo-sub-${i}`, agent_type: type, tool_name: i ? 'Bash' : 'Grep', tool_use_id: `ds${i}`, tool_input: {} });
}
// The thinking session gets a history for the details card / inspect panel: todos and finished tools.
const think = sessions[3];
const todos = [
  { content: 'Read the layout module', status: 'completed', activeForm: 'Reading' },
  { content: 'Add the details card', status: 'in_progress', activeForm: 'Adding' },
  { content: 'Wire terminal focus', status: 'pending', activeForm: 'Wiring' },
];
const history: [string, Record<string, unknown>, boolean][] = [
  ['TodoWrite', { todos }, true],
  ['Read', { file_path: 'C:/Demo/Thinking/src/layout.ts' }, true],
  ['Grep', { pattern: 'deskSeat', path: 'src' }, true],
  ['Bash', { command: 'npm test' }, false],
  ['Edit', { file_path: 'C:/Demo/Thinking/src/details.ts' }, true],
];
for (const [i, [tool_name, tool_input, ok]] of history.entries()) {
  await post(think.id, think.cwd, 'PreToolUse', { tool_name, tool_use_id: `h${i}`, tool_input });
  await post(think.id, think.cwd, ok ? 'PostToolUse' : 'PostToolUseFailure', { tool_name, tool_use_id: `h${i}`, tool_input, tool_response: {}, error: ok ? undefined : 'exit 1' });
}
console.log(`posted demo scenario to ${url}`);

// `node tools/demo.ts <port> escalate`: after the agents have sat down, the asking session escalates
// (walks to reception, rings the bell, the tray flashes).
if (process.argv.includes('escalate')) {
  await new Promise((r) => setTimeout(r, 6000));
  await post(ask.id, ask.cwd, 'Notification', { notification_type: 'idle_prompt' });
  console.log('escalated', ask.id);
}

// Plan usage for the receptionist's card (status line input, PRD §5.7). Demo numbers.
// `usage` posts 37 % for the session; `usage=96` picks the session percentage (receptionist icon).
const usageArg = process.argv.find((a) => a === 'usage' || a.startsWith('usage='));
if (usageArg) {
  const sessionPct = usageArg.includes('=') ? Number(usageArg.split('=')[1]) : 37;
  const now = Math.floor(Date.now() / 1000);
  await fetch(`http://127.0.0.1:${port}/statusline`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: { display_name: 'Demo' },
      rate_limits: {
        five_hour: { used_percentage: sessionPct, resets_at: now + 2 * 3600 + 600 },
        seven_day: { used_percentage: 74, resets_at: now + 4 * 86400 },
      },
    }),
  });
  console.log('usage posted');
}
