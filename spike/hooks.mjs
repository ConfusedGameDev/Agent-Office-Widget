// M0 spike: add or remove the spike's HTTP hooks in the user-level ~/.claude/settings.json.
// Usage: node spike/hooks.mjs install | uninstall | status
// Our entries are recognised by their URL, so existing hooks are never touched.
// Also installs a status line that forwards Claude Code's status line input (plan usage, PRD §5.7) and
// prints nothing; only if no status line is set, so an existing one is never replaced.
// A backup settings.json.agent-office-<timestamp>.bak is written before any change.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.AGENT_OFFICE_PORT ?? 47800);
const URL = `http://127.0.0.1:${PORT}/hook`;
const EVENTS = [
  // PRD §5.1
  'SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure',
  'PermissionRequest', 'Notification', 'Stop', 'SubagentStart', 'SubagentStop',
  // extra, to see whether the state model needs them
  'PermissionDenied', 'StopFailure', 'Elicitation', 'PreCompact',
];
const settingsPath = path.join(os.homedir(), '.claude', 'settings.json');

// Every event posts stdin with curl from an async command hook: HTTP hooks print
// "hook failed: ECONNREFUSED" on every tool call when the logger is down, and SessionStart
// doesn't accept http hooks anyway. Async = never delays Claude Code.
const CURL = `curl.exe -s -m 2 -X POST -H "Content-Type: application/json" --data-binary @- ${URL}`;
// Synchronous (a status line prints what it outputs); the server answers 204 with no body at once,
// and curl fails fast and silently when the widget isn't running.
const STATUS_URL = `http://127.0.0.1:${PORT}/statusline`;
const STATUS_CURL = `curl.exe -s -m 1 -X POST -H "Content-Type: application/json" --data-binary @- ${STATUS_URL}`;
const statusIsOurs = (s) => s?.type === 'command' && s.command === STATUS_CURL;
const hookFor = () => ({ type: 'command', command: CURL, async: true });
const isOurs = (group) => Array.isArray(group?.hooks)
  && group.hooks.some((h) => (h.type === 'http' && h.url === URL) || (h.type === 'command' && h.command === CURL));

function load() {
  return JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
}

function save(settings) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = `${settingsPath}.agent-office-${stamp}.bak`;
  fs.copyFileSync(settingsPath, backup);
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
  console.log(`backup: ${backup}`);
}

const cmd = process.argv[2];
const settings = load();
settings.hooks ??= {};

if (cmd === 'install') {
  let added = 0;
  for (const ev of EVENTS) {
    const groups = (settings.hooks[ev] ??= []);
    if (groups.some(isOurs)) continue;
    // No matcher = every tool / notification type.
    groups.push({ hooks: [hookFor(ev)] });
    added++;
  }
  let status = 'already installed';
  if (!settings.statusLine) {
    settings.statusLine = { type: 'command', command: STATUS_CURL, padding: 0 };
    status = 'installed';
  } else if (!statusIsOurs(settings.statusLine)) {
    status = 'skipped: you already have a status line (usage card needs it to post to ' + STATUS_URL + ')';
  }
  if (added || status === 'installed') save(settings);
  console.log(`installed on ${added} event(s); ${EVENTS.length - added} already present`);
  console.log(`status line: ${status}`);
} else if (cmd === 'uninstall') {
  let removed = 0;
  for (const [ev, groups] of Object.entries(settings.hooks)) {
    const kept = groups.filter((g) => !isOurs(g));
    removed += groups.length - kept.length;
    if (kept.length) settings.hooks[ev] = kept;
    else delete settings.hooks[ev];
  }
  if (!Object.keys(settings.hooks).length) delete settings.hooks;
  const status = statusIsOurs(settings.statusLine);
  if (status) delete settings.statusLine;
  if (removed || status) save(settings);
  console.log(`removed ${removed} spike hook group(s)${status ? ' and the status line' : ''}`);
} else if (cmd === 'status') {
  const on = Object.entries(settings.hooks).filter(([, g]) => g.some(isOurs)).map(([ev]) => ev);
  console.log(on.length ? `spike hooks on: ${on.join(', ')}` : 'no spike hooks installed');
  console.log(`status line: ${statusIsOurs(settings.statusLine) ? 'ours' : settings.statusLine ? 'another one (not ours)' : 'none'}`);
} else {
  console.log('usage: node spike/hooks.mjs install | uninstall | status');
  process.exit(1);
}
