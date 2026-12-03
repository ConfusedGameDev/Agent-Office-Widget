import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRateLimits, UsageStore } from './usage.ts';

// Shape from code.claude.com/docs/en/statusline ("Rate limit usage").
const doc = {
  model: { display_name: 'Opus' },
  rate_limits: {
    five_hour: { used_percentage: 23.5, resets_at: 1738425600 },
    seven_day: { used_percentage: 41.2, resets_at: 1738857600 },
  },
};

test('parses the documented windows in display order, resets in ms', () => {
  assert.deepEqual(parseRateLimits(doc), [
    { key: 'five_hour', label: 'Current session', usedPct: 23.5, resetsAt: 1738425600000 },
    { key: 'seven_day', label: 'Weekly (all models)', usedPct: 41.2, resetsAt: 1738857600000 },
  ]);
});

test('no rate_limits (API key, before the first response) = undefined', () => {
  assert.equal(parseRateLimits({ model: {} }), undefined);
  assert.equal(parseRateLimits(null), undefined);
});

test('windows can be absent independently; spend_limit and junk are skipped', () => {
  const w = parseRateLimits({
    rate_limits: {
      seven_day: { used_percentage: 120 },
      spend_limit: { used_percentage: 5, resets_at: 1 },
      five_hour: { used_percentage: 'x' },
    },
  });
  assert.deepEqual(w, [{ key: 'seven_day', label: 'Weekly (all models)', usedPct: 100, resetsAt: undefined }]);
});

test('per-model weekly windows are shown if Claude Code ever reports them', () => {
  const w = parseRateLimits({ rate_limits: { seven_day_fable: { used_percentage: 7, resets_at: 10 }, five_hour: { used_percentage: 1 } } });
  assert.deepEqual(w?.map((x) => x.label), ['Current session', 'Weekly (Fable)']);
});

test('store: latest report wins, windows past their reset drop out', () => {
  const s = new UsageStore();
  assert.equal(s.current(0), undefined);
  assert.equal(s.ingest({ model: {} }, 1), false);
  assert.equal(s.ingest(doc, 1000), true);
  assert.equal(s.current(1000)?.windows.length, 2);
  assert.deepEqual(s.current(1738425600000)?.windows.map((w) => w.key), ['seven_day']);
  assert.equal(s.current(1000)?.updatedAt, 1000);
});
