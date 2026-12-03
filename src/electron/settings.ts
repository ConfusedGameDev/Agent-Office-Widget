// User settings (PRD §3 tray controls), kept in %APPDATA%\agent-office-widget\settings.json.
// Unknown or malformed values fall back to the defaults, so a hand-edited file can't break start-up.
import { app } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS, type Settings } from '../shared/ipc.ts';
import { log } from './log.ts';

const file = () => join(app.getPath('userData'), 'settings.json');

let current: Settings | undefined;

function sanitize(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  return {
    sounds: typeof r.sounds === 'boolean' ? r.sounds : DEFAULT_SETTINGS.sounds,
  };
}

export function getSettings(): Settings {
  if (current) return current;
  try {
    current = sanitize(JSON.parse(readFileSync(file(), 'utf8')));
  } catch {
    current = { ...DEFAULT_SETTINGS }; // first run, or unreadable
  }
  return current;
}

/** Merge a change, save it, and return the new settings. */
export function updateSettings(change: Partial<Settings>): Settings {
  current = sanitize({ ...getSettings(), ...change });
  try {
    writeFileSync(file(), JSON.stringify(current, null, 2) + '\n');
  } catch (err) {
    log('[settings] save failed:', String(err));
  }
  return current;
}
