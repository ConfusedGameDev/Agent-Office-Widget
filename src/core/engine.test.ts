import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StateEngine } from './engine.ts';
import { normalizeHook } from './normalize.ts';

const CWD = 'C:\\dev\\Proj';

/** Small driver: feeds raw hook payloads at explicit times and reads shown states. */
function setup() {
  const engine = new StateEngine();
  let now = 1_000_000;
  const send = (hook_event_name: string, fields: Record<string, unknown> = {}, sessionId = 'S1') => {
    const ev = normalizeHook({ session_id: sessionId, cwd: CWD, hook_event_name, ...fields }, now);
    assert.ok(ev);
    engine.ingest(ev, now);
    engine.tick(now);
  };
  const advance = (ms: number) => {
    now += ms;
    engine.tick(now);
  };
  const agents = () => engine.snapshot(now).agents;
  const state = (id = 's:S1') => agents().find((a) => a.id === id)?.state;
  const pre = (tool: string, id: string, input: unknown = {}, extra: Record<string, unknown> = {}) =>
    send('PreToolUse', { tool_name: tool, tool_use_id: id, tool_input: input, ...extra });
  const post = (tool: string, id: string, input: unknown = {}, extra: Record<string, unknown> = {}) =>
    send('PostToolUse', { tool_name: tool, tool_use_id: id, tool_input: input, ...extra });
  return { engine, send, advance, agents, state, pre, post, now: () => now };
}

/** A running session that has already arrived. */
function seated() {
  const t = setup();
  t.send('SessionStart', { source: 'resume' });
  t.advance(5_000);
  return t;
}

test('plain turn: thinking, tool activity, then dancing; prompt clears the dance', () => {
  const t = seated();
  assert.equal(t.state(), 'idle');
  t.send('UserPromptSubmit', { prompt: 'fix the bug' });
  assert.equal(t.state(), 'thinking');
  t.pre('Read', 't1', { file_path: 'a.ts' });
  assert.equal(t.state(), 'reading');
  t.post('Read', 't1', { file_path: 'a.ts' });
  assert.equal(t.state(), 'thinking');
  t.pre('Edit', 't2');
  assert.equal(t.state(), 'typing');
  t.post('Edit', 't2');
  t.pre('Bash', 't3', { command: 'npm test' });
  assert.equal(t.state(), 'running');
  t.post('Bash', 't3', { command: 'npm test' });
  t.send('Stop', { last_assistant_message: 'All tests pass.' });
  assert.equal(t.state(), 'dancing');
  assert.equal(t.agents()[0].taskSummary, 'fix the bug');
  assert.equal(t.agents()[0].recentTools.length, 3);
  t.send('UserPromptSubmit', { prompt: 'next' });
  assert.equal(t.state(), 'thinking');
});

test('Stop ending in a question raises the hand; the reply lowers it', () => {
  const t = seated();
  t.send('UserPromptSubmit', { prompt: 'x' });
  t.send('Stop', { last_assistant_message: 'Should I push to `main`?' });
  assert.equal(t.state(), 'raiseHand');
  t.send('UserPromptSubmit', { prompt: 'yes' });
  assert.equal(t.state(), 'thinking');
});

test('permission request raises the hand, idle_prompt escalates, approval clears both', () => {
  const t = seated();
  t.send('UserPromptSubmit', { prompt: 'x' });
  t.pre('Bash', 't1', { command: 'rm -rf build' });
  t.send('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'rm -rf build' } });
  assert.equal(t.state(), 'raiseHand');
  t.send('Notification', { notification_type: 'permission_prompt' });
  assert.equal(t.state(), 'raiseHand');
  t.send('Notification', { notification_type: 'idle_prompt' });
  assert.equal(t.state(), 'escalated');
  assert.equal(t.engine.snapshot(t.now()).counts.raiseHand, 1);
  t.post('Bash', 't1', { command: 'rm -rf build' });
  assert.equal(t.state(), 'thinking');
});

test('idle_prompt after a finished turn does not escalate', () => {
  const t = seated();
  t.send('UserPromptSubmit', { prompt: 'x' });
  t.send('Stop', { last_assistant_message: 'Done.' });
  t.send('Notification', { notification_type: 'idle_prompt' });
  assert.equal(t.state(), 'dancing');
});

test('AskUserQuestion raises the hand at PreToolUse and lowers it at PostToolUse', () => {
  const t = seated();
  t.send('UserPromptSubmit', { prompt: 'x' });
  t.pre('AskUserQuestion', 'q1', { questions: [1] });
  assert.equal(t.state(), 'raiseHand');
  t.send('PermissionRequest', { tool_name: 'AskUserQuestion', tool_input: { questions: [1] } });
  assert.equal(t.state(), 'raiseHand');
  t.post('AskUserQuestion', 'q1', { questions: [1] });
  assert.equal(t.state(), 'thinking');
});

test('parallel tools: finishing one tool keeps the hand raised for the other', () => {
  const t = seated();
  t.send('UserPromptSubmit', { prompt: 'x' });
  t.pre('Bash', 'a', { command: 'ls' });
  t.pre('Bash', 'b', { command: 'git push' });
  t.send('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'git push' } });
  t.post('Bash', 'a', { command: 'ls' });
  assert.equal(t.state(), 'raiseHand');
  t.post('Bash', 'b', { command: 'git push' });
  assert.equal(t.state(), 'thinking');
});

test('sub-agent lifecycle: delegating, intern works with its own states, fist pump, leaves', () => {
  const t = seated();
  t.send('UserPromptSubmit', { prompt: 'x' });
  t.pre('Agent', 'ag', { description: 'search' });
  assert.equal(t.state(), 'delegating');
  t.send('SubagentStart', { agent_id: 'A1', agent_type: 'Explore' });
  assert.equal(t.state(), 'thinking');
  assert.equal(t.state('a:A1'), 'arriving');
  const intern = t.agents().find((a) => a.id === 'a:A1')!;
  assert.equal(intern.parentId, 's:S1');
  assert.equal(intern.label, 'Explore');
  assert.notEqual(intern.cubicleId, null);
  t.advance(4_000);
  t.pre('Grep', 'g1', {}, { agent_id: 'A1', agent_type: 'Explore' });
  assert.equal(t.state('a:A1'), 'reading');
  assert.equal(t.state(), 'thinking', 'sub-agent tools never change the parent');
  t.post('Grep', 'g1', {}, { agent_id: 'A1', agent_type: 'Explore' });
  t.send('SubagentStop', { agent_id: 'A1', agent_type: 'Explore' });
  assert.equal(t.state('a:A1'), 'fistPump');
  t.advance(1_600);
  assert.equal(t.state('a:A1'), 'leaving');
  t.advance(6_000);
  assert.equal(t.state('a:A1'), undefined);
});

test("a sub-agent's permission prompt raises the parent's hand", () => {
  const t = seated();
  t.send('UserPromptSubmit', { prompt: 'x' });
  t.pre('Agent', 'ag');
  t.send('SubagentStart', { agent_id: 'A1', agent_type: 'general-purpose' });
  t.pre('Bash', 'b1', { command: 'deploy' }, { agent_id: 'A1' });
  t.send('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'deploy' }, agent_id: 'A1' });
  assert.equal(t.state(), 'raiseHand');
  t.post('Bash', 'b1', { command: 'deploy' }, { agent_id: 'A1' });
  assert.equal(t.state(), 'thinking');
});

test('SubagentStop without SubagentStart is ignored (internal helpers)', () => {
  const t = seated();
  t.send('SubagentStop', { agent_id: 'helper', agent_type: '' });
  assert.equal(t.agents().length, 1);
});

test('resume ghost never appears; the resumed session does', () => {
  const t = setup();
  t.send('SessionStart', { source: 'startup' }, 'GHOST');
  assert.equal(t.agents().length, 0, 'startup is debounced');
  t.advance(6_000);
  t.send('SessionEnd', { reason: 'resume' }, 'GHOST');
  t.send('SessionStart', { source: 'resume' }, 'REAL');
  t.advance(20_000);
  assert.deepEqual(t.agents().map((a) => a.id), ['s:REAL']);
});

test('a fresh session appears after the debounce, or at once on its first prompt', () => {
  const t = setup();
  t.send('SessionStart', { source: 'startup' }, 'A');
  t.advance(10_001);
  assert.equal(t.state('s:A'), 'arriving');
  t.send('SessionStart', { source: 'startup' }, 'B');
  t.send('UserPromptSubmit', { prompt: 'hi' }, 'B');
  assert.ok(t.state('s:B'));
});

test('/clear hands the desk over to the new session id without leaving', () => {
  const t = seated();
  const desk = t.agents()[0].deskId;
  t.send('UserPromptSubmit', { prompt: 'x' });
  t.send('SessionEnd', { reason: 'clear' });
  assert.equal(t.state(), 'idle');
  t.send('SessionStart', { source: 'clear' }, 'S2');
  t.send('UserPromptSubmit', { prompt: 'new task' }, 'S2');
  const [a] = t.agents();
  assert.equal(t.agents().length, 1);
  assert.equal(a.id, 's:S1', 'same character');
  assert.equal(a.sessionId, 'S2');
  assert.equal(a.deskId, desk);
  assert.equal(a.state, 'thinking');
  t.send('SessionEnd', { reason: 'prompt_input_exit' }, 'S2');
  assert.equal(t.state(), 'leaving');
});

test('/clear with no new session leaves after the handover window', () => {
  const t = seated();
  t.send('SessionEnd', { reason: 'clear' });
  t.advance(10_001);
  assert.equal(t.state(), 'leaving');
});

test('compact keeps the session and its state', () => {
  const t = seated();
  t.send('UserPromptSubmit', { prompt: 'x' });
  t.pre('Bash', 'b');
  t.send('SessionStart', { source: 'compact' });
  assert.equal(t.state(), 'running');
  assert.equal(t.agents().length, 1);
});

test('events from an unknown (already running) session create it at once', () => {
  const t = setup();
  t.pre('Read', 'r1');
  assert.equal(t.agents().length, 1);
  t.advance(4_000);
  assert.equal(t.state(), 'reading');
  const u = setup();
  u.post('Bash', 'b0');
  u.advance(4_000);
  assert.equal(u.state(), 'thinking', 'first seen mid-turn via PostToolUse');
});

test('exit then resume before the walk-out ends turns the worker around', () => {
  const t = seated();
  t.send('SessionEnd', { reason: 'prompt_input_exit' });
  assert.equal(t.state(), 'leaving');
  t.advance(2_000);
  t.send('SessionStart', { source: 'resume' });
  assert.equal(t.state(), 'idle');
});

test('staleness: 30 min without events puts the worker to sleep; a raised hand stays up', () => {
  const t = seated();
  t.send('UserPromptSubmit', { prompt: 'x' });
  t.send('Stop', { last_assistant_message: 'Done.' });
  t.advance(31 * 60_000);
  assert.equal(t.state(), 'idle');
  assert.equal(t.agents()[0].asleep, true);
  const u = seated();
  u.send('Stop', { last_assistant_message: 'Which one?' });
  u.advance(31 * 60_000);
  assert.equal(u.state(), 'raiseHand');
});

test('transcript growth counts as activity for staleness', () => {
  const t = seated();
  t.advance(29 * 60_000);
  t.engine.transcript('S1', { grew: true, model: 'claude-opus-5-5', contextTokens: 1234, title: 'Fix bug' }, t.now());
  t.advance(2 * 60_000);
  const [a] = t.agents();
  assert.equal(a.asleep, false);
  assert.equal(a.model, 'claude-opus-5-5');
  assert.equal(a.title, 'Fix bug');
});

test('tool failure flashes error for 2 s; an interrupt ends the turn instead', () => {
  const t = seated();
  t.send('UserPromptSubmit', { prompt: 'x' });
  t.pre('Bash', 'b');
  t.send('PostToolUseFailure', { tool_name: 'Bash', tool_use_id: 'b', error: 'exit 1' });
  assert.equal(t.state(), 'error');
  t.advance(2_100);
  assert.equal(t.state(), 'thinking');
  t.pre('Bash', 'c');
  t.send('PostToolUseFailure', { tool_name: 'Bash', tool_use_id: 'c', is_interrupt: true });
  assert.equal(t.state(), 'idle');
});

test('acknowledge stops the dance', () => {
  const t = seated();
  t.send('Stop', { last_assistant_message: 'Done.' });
  t.engine.acknowledge('s:S1', t.now());
  t.engine.tick(t.now());
  assert.equal(t.state(), 'idle');
});

test('desks stick to project folders across sessions', () => {
  const t = setup();
  const start = (sid: string, cwd: string) => {
    const ev = normalizeHook({ session_id: sid, cwd, hook_event_name: 'SessionStart', source: 'resume' }, t.now());
    t.engine.ingest(ev!, t.now());
  };
  start('A', 'C:\\p\\alpha');
  start('B', 'C:\\p\\beta');
  t.advance(0);
  const deskOf = (id: string) => t.agents().find((a) => a.id === id)?.deskId;
  const alpha = deskOf('s:A');
  assert.notEqual(alpha, deskOf('s:B'));
  t.engine.ingest(normalizeHook({ session_id: 'A', hook_event_name: 'SessionEnd', reason: 'other' }, t.now())!, t.now());
  t.advance(7_000);
  start('C', 'C:\\p\\gamma');
  start('A2', 'c:/p/alpha/');
  t.advance(0);
  assert.equal(deskOf('s:A2'), alpha, 'alpha gets its old desk back');
  assert.notEqual(deskOf('s:C'), alpha);
});

test('on break: idle or done sessions wander to the water cooler after 2 min, and come back on activity', () => {
  const t = seated();
  const view = () => t.agents()[0];
  assert.equal(view().onBreak, false);
  t.advance(113_000); // seated() already spent 5 s: 118 s since the last event
  assert.equal(view().onBreak, false);
  t.advance(3_000);
  assert.equal(view().onBreak, true);
  assert.equal(view().state, 'idle');
  t.send('UserPromptSubmit', { prompt: 'go' });
  assert.equal(view().onBreak, false);

  // Done but not acknowledged: still dancing (lamp stays green), but off to the cooler.
  t.send('Stop', { last_assistant_message: 'Done.' });
  t.advance(121_000);
  assert.equal(view().state, 'dancing');
  assert.equal(view().onBreak, true);
});

test('on break: never while asking, and not once asleep (sleeps at the desk)', () => {
  const t = seated();
  t.send('UserPromptSubmit', { prompt: 'go' });
  t.send('Stop', { last_assistant_message: 'Which option do you want?' });
  t.advance(10 * 60_000);
  assert.equal(t.agents()[0].state, 'raiseHand');
  assert.equal(t.agents()[0].onBreak, false);

  const u = seated();
  u.advance(31 * 60_000);
  assert.equal(u.agents()[0].asleep, true);
  assert.equal(u.agents()[0].onBreak, false);
});
