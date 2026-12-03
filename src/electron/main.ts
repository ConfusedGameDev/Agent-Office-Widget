// Electron main process: state engine + event server + window manager + tray.
import { app, dialog, globalShortcut, ipcMain, net, protocol, type Tray } from 'electron';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, normalize, sep } from 'node:path';
import { writeFileSync } from 'node:fs';
import debugHtml from '../server/debug.html?raw';
import { createRuntime, portInUseMessage, type Runtime } from '../runtime.ts';
import { IPC, type WindowMode } from '../shared/ipc.ts';
import { createTray, setTrayAlert } from './tray.ts';
import { log } from './log.ts';
import { focusClaudeApp, focusTerminal, identifyHookClient, stopTerminalHelper, warmTerminalHelper } from './terminal.ts';
import { WindowManager } from './window.ts';
import { getSettings, updateSettings } from './settings.ts';

const PORT = Number(process.env.AGENT_OFFICE_PORT ?? 47800);
const here = fileURLToPath(new URL('.', import.meta.url));

let wm: WindowManager | undefined;
let runtime: Runtime | undefined;
let tray: Tray | undefined;
let trayAlert = false;

// The renderer loads its models from office://assets/<file>: Chromium's fetch (used by three's loaders)
// can't read file:// pages' neighbours. Served from <app>/assets, or AGENT_OFFICE_ASSETS_DIR (tests).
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
  });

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
    if (typeof on !== 'boolean') return;
    log('[settings] sounds', on ? 'on' : 'off');
    wm?.send(IPC.settings, updateSettings({ sounds: on }));
  });

  globalShortcut.register('Control+Alt+O', () => wm?.toggleVisible());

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

  tray = createTray({
    toggleVisible: () => wm?.toggleVisible(),
    openFull: () => {
      wm?.show();
      wm?.setMode('full');
    },
    quit: () => app.quit(),
    debugUrl: `http://127.0.0.1:${PORT}/`,
  });
}

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  runtime?.stop();
  stopTerminalHelper();
  tray?.destroy();
});
