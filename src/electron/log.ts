// Append-only diagnostics log: %APPDATA%\agent-office-widget\agent-office.log (rotated at 1 MB).
// The widget has no visible console, so renderer errors, GPU context loss and crashes land here.
import { app } from 'electron';
import { appendFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MAX_BYTES = 1024 * 1024;

export function logPath() {
  return join(app.getPath('userData'), 'agent-office.log');
}

export function log(...parts: unknown[]) {
  const line = `${new Date().toISOString()} ${parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}\n`;
  const path = logPath();
  try {
    if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) renameSync(path, `${path}.1`);
    appendFileSync(path, line);
  } catch {
    // Logging must never take the app down.
  }
}
