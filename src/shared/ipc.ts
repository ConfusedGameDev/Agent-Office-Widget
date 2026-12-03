// The API the preload exposes to the renderer as window.office.
import type { Snapshot } from '../core/types.ts';

export type WindowMode = 'widget' | 'full';

/** Persisted user settings (src/electron/settings.ts). */
export interface Settings {
  /** Sounds on (decided 2026-12-03: on by default; mute button in the widget and full mode). */
  sounds: boolean;
}

export const DEFAULT_SETTINGS: Settings = { sounds: true };

export interface OfficeApi {
  onSnapshot(cb: (s: Snapshot) => void): void;
  onMode(cb: (mode: WindowMode) => void): void;
  /** Widget mode: capture the mouse (true) or let clicks fall through to the windows below (false). */
  setInteractive(interactive: boolean): void;
  setMode(mode: WindowMode): void;
  toggleFullscreen(): void;
  acknowledge(agentId: string): void;
  /** Bring the agent's terminal window to the front (sub-agents: their session's). */
  focusTerminal(agentId: string): void;
  /** The manager's double-click: bring the Claude desktop app to the front, or start it. */
  openClaudeApp(): void;
  /** Current settings now, and again whenever they change (tray or renderer). */
  onSettings(cb: (s: Settings) => void): void;
  setSounds(on: boolean): void;
}

export const IPC = {
  snapshot: 'office:snapshot',
  mode: 'office:mode',
  interactive: 'office:interactive',
  setMode: 'office:set-mode',
  fullscreen: 'office:fullscreen',
  ack: 'office:ack',
  ready: 'office:ready',
  focusTerminal: 'office:focus-terminal',
  openClaudeApp: 'office:open-claude-app',
  settings: 'office:settings',
  setSounds: 'office:set-sounds',
} as const;
