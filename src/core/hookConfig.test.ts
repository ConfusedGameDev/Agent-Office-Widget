import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOOK_EVENTS, hookCommand, hookStatus, installHooks, statusLineCommand, uninstallHooks } from './hookConfig.ts';

const PORT = 47800;
const theirs = { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'my-guard.sh' }] }] }, model: 'opus' };

test('install adds an async curl hook on every event and the status line; keeps other hooks', () => {
  const r = installHooks(theirs, PORT);
  assert.equal(r.changed, true);
  const s = hookStatus(r.settings, PORT);
  assert.deepEqual(s.missing, []);
  assert.equal(s.events.length, HOOK_EVENTS.length);
  assert.equal(s.statusLine, 'ours');
  const pre = (r.settings.hooks as Record<string, { hooks: { command: string; async?: boolean }[] }[]>).PreToolUse;
  assert.equal(pre[0].hooks[0].command, 'my-guard.sh');
  assert.deepEqual(pre[1].hooks[0], { type: 'command', command: hookCommand(PORT), async: true });
  assert.equal(r.settings.model, 'opus');
  assert.equal((theirs.hooks.PreToolUse as unknown[]).length, 1, 'input not mutated');
});

test('install twice is a no-op (repair only fills gaps)', () => {
  const once = installHooks(theirs, PORT).settings;
  const twice = installHooks(once, PORT);
  assert.equal(twice.changed, false);
  assert.deepEqual(twice.settings, once);
  // A removed event gets repaired.
  const broken = structuredClone(once) as { hooks: Record<string, unknown> };
  delete broken.hooks.Stop;
  const fixed = installHooks(broken, PORT);
  assert.equal(fixed.changed, true);
  assert.match(fixed.summary, /1 event/);
});

test('an existing status line is never replaced', () => {
  const r = installHooks({ statusLine: { type: 'command', command: 'starship' } }, PORT);
  assert.deepEqual(r.settings.statusLine, { type: 'command', command: 'starship' });
  assert.equal(hookStatus(r.settings, PORT).statusLine, 'other');
  assert.match(r.summary, /skipped/);
});

test('uninstall removes only ours, then is a no-op', () => {
  const installed = installHooks(theirs, PORT).settings;
  const r = uninstallHooks(installed, PORT);
  assert.equal(r.changed, true);
  assert.deepEqual(r.settings, theirs);
  assert.equal(uninstallHooks(r.settings, PORT).changed, false);
  // Someone else's status line stays.
  const other = uninstallHooks({ statusLine: { type: 'command', command: statusLineCommand(47801) } }, PORT);
  assert.equal(other.changed, false);
});

test('same command strings the M0 spike installed (existing installs stay recognised)', () => {
  assert.equal(hookCommand(PORT), 'curl.exe -s -m 2 -X POST -H "Content-Type: application/json" --data-binary @- http://127.0.0.1:47800/hook');
  assert.equal(statusLineCommand(PORT), 'curl.exe -s -m 1 -X POST -H "Content-Type: application/json" --data-binary @- http://127.0.0.1:47800/statusline');
});
