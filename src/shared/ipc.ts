// The API the preload exposes to the renderer as window.office.
import type { Snapshot } from '../core/types.ts';

export type WindowMode = 'widget' | 'full';

export type DockCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
export const DOCK_CORNERS: DockCorner[] = ['bottom-right', 'bottom-left', 'top-right', 'top-left'];
/** Widget opacity choices in the tray (1 = solid). */
export const OPACITIES = [1, 0.85, 0.7, 0.55];

/** Persisted user settings (src/electron/settings.ts). */
export interface Settings {
  /** Sounds on (decided 2026-12-03: on by default; mute button in the widget and full mode). */
  sounds: boolean;
  dock: DockCorner;
  /** Electron display id of the monitor to dock on; null = the primary (also used when it's gone). */
  monitor: number | null;
  /** Widget opacity; full mode is always solid. */
  opacity: number;
  /** Start with Windows (installed app only). */
  startAtLogin: boolean;
  /** The first-run "connect to Claude Code?" question was answered (asked once). */
  hooksAsked: boolean;
}

export const DEFAULT_SETTINGS: Settings = { sounds: true, dock: 'bottom-right', monitor: null, opacity: 1, startAtLogin: false, hooksAsked: false };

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
