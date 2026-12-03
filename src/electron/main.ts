// Electron main process: state engine + event server + window manager + tray.
import { hookStatusFile, installHooksFile, uninstallHooksFile } from '../hooksFile.ts';
import { HOOK_EVENTS } from '../core/hookConfig.ts';
import { app, dialog, globalShortcut, ipcMain, net, protocol, screen, type Tray } from 'electron';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, normalize, sep } from 'node:path';
import { existsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import debugHtml from '../server/debug.html?raw';
import { createRuntime, portInUseMessage, type Runtime } from '../runtime.ts';
import { IPC, type WindowMode } from '../shared/ipc.ts';
import { nextDock, orderDisplays, type DisplayInfo } from '../core/dock.ts';
import { createTray, setTrayAlert } from './tray.ts';
import { log } from './log.ts';
import { focusClaudeApp, focusTerminal, identifyHookClient, stopTerminalHelper, warmTerminalHelper } from './terminal.ts';
import { WindowManager } from './window.ts';
import { getSettings, updateSettings } from './settings.ts';
import type { Settings } from '../shared/ipc.ts';

const PORT = Number(process.env.AGENT_OFFICE_PORT ?? 47800);
const here = fileURLToPath(new URL('.', import.meta.url));

let wm: WindowManager | undefined;
let runtime: Runtime | undefined;
let tray: Tray | undefined;
let updateTrayMenu: ((s: Settings) => void) | undefined;
/** The dock-cycling shortcut that registered (another app may hold the first choice), for the tray. */
let dockKey: string | undefined;

/** Connected monitors, left to right, in the form src/core/dock.ts works with. */
function displays(): DisplayInfo[] {
  const primary = screen.getPrimaryDisplay().id;
  return orderDisplays(screen.getAllDisplays().map((d) => ({ id: d.id, primary: d.id === primary, bounds: d.bounds })));
}

/** Ctrl+Alt+P: the next corner clockwise, then on to the next monitor (src/core/dock.ts). */
function registerDockShortcut() {
  const cycle = () => {
    const s = getSettings();
    changeSettings(nextDock(displays(), s.monitor, s.dock));
  };
  for (const key of ['Control+Alt+P', 'Control+Alt+Shift+P']) {
    if (globalShortcut.register(key, cycle)) {
      dockKey = key.replace('Control', 'Ctrl');
      return;
    }
    log('[shortcut]', key, 'is taken by another app');
  }
}

/** Save a settings change and apply it everywhere (window, login item, renderer, tray menu). */
function changeSettings(change: Partial<Settings>) {
  const before = getSettings();
  const s = updateSettings(change);
  log('[settings]', JSON.stringify(change));
  if (s.dock !== before.dock || s.monitor !== before.monitor) wm?.setDock(s.dock, s.monitor);
  if (s.opacity !== before.opacity) wm?.setOpacity(s.opacity);
  if (s.startAtLogin !== before.startAtLogin) applyLoginItem(s.startAtLogin);
  wm?.send(IPC.settings, s);
  updateTrayMenu?.(s);
}

function hookSummary() {
  try {
    const s = hookStatusFile(PORT);
    const hooks = s.missing.length === 0 ? 'on' : s.events.length ? `partly on (${s.events.length}/${HOOK_EVENTS.length})` : 'off';
    return `Hooks: ${hooks} · status line: ${s.statusLine === 'ours' ? 'on' : s.statusLine === 'other' ? 'your own' : 'off'}`;
  } catch {
    return 'Hooks: settings.json unreadable';
  }
}

/** Tray: install/repair or remove our hooks and status line, then say what happened. */
async function runHooks(kind: 'install' | 'uninstall') {
  if (kind === 'uninstall') {
    const { response } = await dialog.showMessageBox({
      type: 'question',
      buttons: ['Uninstall', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Agent Office',
      message: 'Remove the Agent Office hooks and status line from Claude Code?',
      detail: "Only the widget's own entries are removed, and a backup of settings.json is made first. The office stops updating until you install them again.",
    });
    if (response !== 0) return;
  }
  try {
    const r = kind === 'install' ? installHooksFile(PORT) : uninstallHooksFile(PORT);
    log('[hooks]', kind, r.summary, r.backup ?? '');
    updateTrayMenu?.(getSettings());
    await dialog.showMessageBox({
      type: 'info',
      title: 'Agent Office',
      message: r.summary,
      detail: r.backup ? `Backup: ${r.backup}\nRunning sessions pick up the change right away.` : undefined,
    });
  } catch (err) {
    log('[hooks]', kind, 'failed:', String(err));
    dialog.showErrorBox('Agent Office', `Could not update Claude Code's settings.json:\n${String(err instanceof Error ? err.message : err)}`);
  }
}

/**
 * First run on a PC: offer to connect to Claude Code (add the hooks and status line). Asked once;
 * the tray's Install / repair does the same later. Skipped when the hooks are already there.
 */
async function offerHooks() {
  if (getSettings().hooksAsked) return;
  let missing = true;
  try {
    missing = hookStatusFile(PORT).events.length === 0;
  } catch {
    // unreadable settings.json: let the tray report it rather than ask here
    return;
  }
  if (!missing) {
    changeSettings({ hooksAsked: true });
    return;
  }
  const claudeDir = existsSync(join(homedir(), '.claude'));
  const { response } = await dialog.showMessageBox({
    type: 'question',
    buttons: ['Connect', 'Not now'],
    defaultId: 0,
    cancelId: 1,
    title: 'Agent Office',
    message: 'Connect Agent Office to Claude Code?',
    detail:
      (claudeDir ? '' : "Claude Code doesn't seem to be set up on this PC yet (no .claude folder); you can still connect now.\n\n") +
      "This adds small hooks (and, if you don't have one, a silent status line for plan usage) to ~/.claude/settings.json, " +
      'so each Claude Code session shows up in the office. A backup is made first. You can undo it any time from the tray.',
  });
  changeSettings({ hooksAsked: true });
  if (response === 0) await runHooks('install');
}

function applyLoginItem(on: boolean) {
  if (!app.isPackaged) return; // a dev run would register electron.exe: installed app only
  app.setLoginItemSettings({ openAtLogin: on });
}
let trayAlert = false;

// The renderer loads its models from office://assets/<file>: Chromium's fetch (used by three's loaders)
// can't read file:// pages' neighbours. Served from <app>/assets, or AGENT_OFFICE_ASSETS_DIR (tests).
// The installed app is named "Agent Office", which would move its data folder; keep the one dev runs
// use (%APPDATA%gent-office-widget: settings, log) so both share settings.
app.setPath('userData', join(app.getPath('appData'), 'agent-office-widget'));

protocol.registerSchemesAsPrivileged([{ scheme: 'office', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

function serveAssets() {
  const dir = normalize(process.env.AGENT_OFFICE_ASSETS_DIR || join(app.getAppPath(), 'assets'));
  protocol.handle('office', (req) => {
    const url = new URL(req.url);
    const file = normalize(join(dir, decodeURIComponent(url.pathname)));
    if (url.host !== 'assets' || !file.startsWith(dir + sep)) return new Response('not found', { status: 404 });
    // The page is file:// (origin 'null'), so the response needs a CORS header.
    return net.fetch(pathToFileURL(file).toString()).then(
      (res) => new Response(res.body, { status: res.status, headers: { 'Content-Type': 'model/gltf-binary', 'Access-Control-Allow-Origin': '*' } }),
    ).catch((err) => {
      log('[assets] cannot read', file, String(err));
      return new Response('not found', { status: 404 });
    });
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => wm?.show());
  app.setAppUserModelId('com.confusedgamedev.agentoffice');
  app.whenReady().then(start);
}

async function start() {
  serveAssets();
  runtime = createRuntime({
    port: PORT,
    token: process.env.AGENT_OFFICE_TOKEN,
    debugHtml,
    onHookClient: identifyHookClient,
    onSnapshot: (s) => {
      wm?.send(IPC.snapshot, s);
      const escalated = s.agents.some((a) => a.state === 'escalated');
      if (tray && escalated !== trayAlert) {
        trayAlert = escalated;
        setTrayAlert(tray, escalated);
        log('[tray] alert', escalated ? 'on' : 'off');
      }
    },
  });
  try {
    await runtime.start();
    warmTerminalHelper();
  } catch (err) {
    dialog.showErrorBox('Agent Office', portInUseMessage(err, PORT));
    app.quit();
    return;
  }

  wm = new WindowManager(join(here, '../preload/index.cjs'), (win) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (devUrl) win.loadURL(devUrl);
    else win.loadFile(join(here, '../renderer/index.html'));
  }, { dock: getSettings().dock, monitor: getSettings().monitor, opacity: getSettings().opacity });

  ipcMain.on(IPC.ready, (e) => {
    e.sender.send(IPC.settings, getSettings());
    e.sender.send(IPC.mode, wm!.mode);
    e.sender.send(IPC.snapshot, runtime!.snapshot());
  });
  ipcMain.on(IPC.interactive, (_e, on: unknown) => wm?.setInteractive(on === true));
  ipcMain.on(IPC.setMode, (_e, mode: WindowMode) => {
    if (mode === 'widget' || mode === 'full') wm?.setMode(mode);
  });
  ipcMain.on(IPC.fullscreen, () => wm?.toggleFullscreen());
  ipcMain.on(IPC.ack, (_e, id: unknown) => {
    if (typeof id === 'string') runtime?.acknowledge(id);
  });
  ipcMain.on(IPC.focusTerminal, (_e, id: unknown) => {
    const agent = typeof id === 'string' ? runtime?.snapshot().agents.find((a) => a.id === id) : undefined;
    if (agent) void focusTerminal(agent.sessionId); // sub-agents share their session's terminal
  });

  ipcMain.on(IPC.openClaudeApp, () => void focusClaudeApp());
  ipcMain.on(IPC.setSounds, (_e, on: unknown) => {
    if (typeof on === 'boolean') changeSettings({ sounds: on });
  });

  globalShortcut.register('Control+Alt+O', () => wm?.toggleVisible());
  registerDockShortcut();

  // Dev hooks: AGENT_OFFICE_MODE=full starts in full mode; AGENT_OFFICE_CAPTURE=<file.png> saves a
  // screenshot after AGENT_OFFICE_CAPTURE_DELAY ms (default 4000) and quits. Used to check rendering.
  if (process.env.AGENT_OFFICE_MODE === 'full') wm.win.webContents.once('did-finish-load', () => setTimeout(() => wm?.setMode('full'), 300));
  // AGENT_OFFICE_LOSE_CONTEXT=1 drops the WebGL context 1.5 s after load and restores it 0.5 s later
  // (checks the renderer's recovery; =norestore leaves it lost to exercise the reload fallback).
  const lose = process.env.AGENT_OFFICE_LOSE_CONTEXT;
  if (lose) {
    wm.win.webContents.once('did-finish-load', () => setTimeout(() => {
      void wm?.win.webContents.executeJavaScript(`(() => {
        const ext = document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
        ext.loseContext();
        ${lose === 'norestore' ? '' : 'setTimeout(() => ext.restoreContext(), 500);'}
      })()`);
    }, 1500));
  }
  const capture = process.env.AGENT_OFFICE_CAPTURE;
  if (capture) {
    const look = process.env.AGENT_OFFICE_LOOK; // 'ex,ey,ez,tx,ty,tz': camera for the capture
    if (look) {
      const n = look.split(',').map(Number);
      setTimeout(() => void wm?.win.webContents.executeJavaScript(`window.__look([${n.slice(0, 3)}],[${n.slice(3, 6)}])`), Number(process.env.AGENT_OFFICE_CAPTURE_DELAY ?? 4000) - 500);
    }
    const focus = process.env.AGENT_OFFICE_FOCUS; // session id: bring its terminal to the front
    if (focus) setTimeout(() => void focusTerminal(focus), Number(process.env.AGENT_OFFICE_CAPTURE_DELAY ?? 4000) - 1500);
    const open = process.env.AGENT_OFFICE_DETAILS; // agent id: open its details card for the capture
    if (open) setTimeout(() => void wm?.win.webContents.executeJavaScript(`window.__details(${JSON.stringify(open)})`), Number(process.env.AGENT_OFFICE_CAPTURE_DELAY ?? 4000) - 700);
    setTimeout(async () => {
      console.log('debug', await wm!.win.webContents.executeJavaScript('JSON.stringify(window.__debug?.())').catch(String));
      const img = await wm!.win.webContents.capturePage();
      writeFileSync(capture, img.toPNG());
      app.quit();
    }, Number(process.env.AGENT_OFFICE_CAPTURE_DELAY ?? 4000));
  }

  const t = createTray(
    {
      toggleVisible: () => wm?.toggleVisible(),
      openFull: () => {
        wm?.show();
        wm?.setMode('full');
      },
      quit: () => app.quit(),
      change: changeSettings,
      hookSummary,
      installHooks: () => void runHooks('install'),
      uninstallHooks: () => void runHooks('uninstall'),
      canStartAtLogin: app.isPackaged,
      dockKey: () => dockKey,
      displays,
      debugUrl: `http://127.0.0.1:${PORT}/`,
    },
    getSettings(),
  );
  tray = t.tray;
  updateTrayMenu = t.update;
  // Keep the login item in step with the saved setting (e.g. after reinstalling to another folder).
  if (app.isPackaged) applyLoginItem(getSettings().startAtLogin);
  if (!process.env.AGENT_OFFICE_CAPTURE) void offerHooks();
}

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  runtime?.stop();
  stopTerminalHelper();
  tray?.destroy();
});
