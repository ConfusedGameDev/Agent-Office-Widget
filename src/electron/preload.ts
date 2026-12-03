// Exposes window.office to the renderer. Nothing else from Node or Electron reaches the page.
import { contextBridge, ipcRenderer } from 'electron';
import type { Snapshot } from '../core/types.ts';
import { IPC, type OfficeApi, type Settings, type WindowMode } from '../shared/ipc.ts';

const api: OfficeApi = {
  onSnapshot(cb) {
    ipcRenderer.on(IPC.snapshot, (_e, s: Snapshot) => cb(s));
    ipcRenderer.send(IPC.ready);
  },
  onMode(cb) {
    ipcRenderer.on(IPC.mode, (_e, m: WindowMode) => cb(m));
  },
  setInteractive: (on) => ipcRenderer.send(IPC.interactive, on),
  setMode: (mode) => ipcRenderer.send(IPC.setMode, mode),
  toggleFullscreen: () => ipcRenderer.send(IPC.fullscreen),
  acknowledge: (id) => ipcRenderer.send(IPC.ack, id),
  focusTerminal: (id) => ipcRenderer.send(IPC.focusTerminal, id),
  openClaudeApp: () => ipcRenderer.send(IPC.openClaudeApp),
  onSettings(cb) {
    ipcRenderer.on(IPC.settings, (_e, s: Settings) => cb(s));
  },
  setSounds: (on) => ipcRenderer.send(IPC.setSounds, on),
};

contextBridge.exposeInMainWorld('office', api);
