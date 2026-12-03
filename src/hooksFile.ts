// Reads and writes Claude Code's user settings for the hook installer (src/core/hookConfig.ts holds
// the logic). A backup settings.json.agent-office-<time>.bak is written before every change.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { hookStatus, installHooks, uninstallHooks, type Change, type HookStatus } from './core/hookConfig.ts';

export const claudeSettingsPath = () => join(homedir(), '.claude', 'settings.json');

function read(path: string): Record<string, unknown> {
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, '')) as Record<string, unknown>;
}

function apply(change: (s: Record<string, unknown>, port: number) => Change, port: number, path: string) {
  const r = change(read(path), port);
  let backup: string | undefined;
  if (r.changed) {
    if (existsSync(path)) {
      backup = `${path}.agent-office-${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
      copyFileSync(path, backup);
    } else mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(r.settings, null, 2) + '\n');
  }
  return { summary: r.summary, changed: r.changed, backup };
}

export const installHooksFile = (port: number, path = claudeSettingsPath()) => apply(installHooks, port, path);
export const uninstallHooksFile = (port: number, path = claudeSettingsPath()) => apply(uninstallHooks, port, path);
export const hookStatusFile = (port: number, path = claudeSettingsPath()): HookStatus => hookStatus(read(path), port);
