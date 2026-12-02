import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TranscriptTail } from './transcript.ts';

const assistant = (model: string, input: number, cacheRead: number) =>
  JSON.stringify({ type: 'assistant', isSidechain: false, message: { role: 'assistant', model, usage: { input_tokens: input, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: 10, output_tokens: 5 } } });

test('reads model, context tokens and title, then only new bytes', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aow-'));
  const file = path.join(dir, 't.jsonl');
  await fs.writeFile(file, [
    JSON.stringify({ type: 'user', message: { role: 'user', content: 'hi' } }),
    assistant('claude-opus-5-5', 4, 1000),
    JSON.stringify({ type: 'ai-title', aiTitle: 'Fix the bug' }),
    '',
  ].join('\n'));

  const tail = new TranscriptTail(file);
  const first = await tail.poll();
  assert.deepEqual(first, { model: 'claude-opus-5-5', contextTokens: 1014, title: 'Fix the bug', grew: false });

  assert.deepEqual(await tail.poll(), { grew: false });

  // A line written in two pieces is only parsed once complete.
  const line = assistant('claude-sonnet-5-5', 1, 2000);
  await fs.appendFile(file, line.slice(0, 20));
  assert.deepEqual(await tail.poll(), { grew: true });
  await fs.appendFile(file, line.slice(20) + '\n');
  assert.deepEqual(await tail.poll(), { model: 'claude-sonnet-5-5', contextTokens: 2011, grew: true });

  assert.equal(await new TranscriptTail(path.join(dir, 'missing.jsonl')).poll(), null);
  await fs.rm(dir, { recursive: true });
});
