import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/ipc.ts';
import { sanitizeSettings } from './settings.ts';

test('first run and junk files get the defaults (sounds on)', () => {
  assert.deepEqual(sanitizeSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(sanitizeSettings('nope'), DEFAULT_SETTINGS);
  assert.equal(DEFAULT_SETTINGS.sounds, true);
});

test('valid values are kept, bad ones fall back one by one', () => {
  const s = sanitizeSettings({ sounds: false, dock: 'top-left', monitor: 2779098405, opacity: 0.7, startAtLogin: true, hooksAsked: true });
  assert.deepEqual(s, { sounds: false, dock: 'top-left', monitor: 2779098405, opacity: 0.7, startAtLogin: true, hooksAsked: true });
  const bad = sanitizeSettings({ sounds: 'yes', dock: 'middle', monitor: '2', opacity: 0.3, startAtLogin: 1, hooksAsked: 'no', extra: 5 });
  assert.deepEqual(bad, DEFAULT_SETTINGS);
});
