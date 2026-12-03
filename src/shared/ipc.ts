// The API the preload exposes to the renderer as window.office.
import type { Snapshot } from '../core/types.ts';

export type WindowMode = 'widget' | 'full';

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
} as const;
