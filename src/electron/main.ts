// Electron main process: state engine + event server + window manager + tray.
import { app, dialog, globalShortcut, ipcMain, type Tray } from 'electron';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import debugHtml from '../server/debug.html?raw';
import { createRuntime, portInUseMessage, type Runtime } from '../runtime.ts';
import { IPC, type WindowMode } from '../shared/ipc.ts';
import { createTray } from './tray.ts';
import { WindowManager } from './window.ts';

const PORT = Number(process.env.AGENT_OFFICE_PORT ?? 47800);
const here = fileURLToPath(new URL('.', import.meta.url));

let wm: WindowManager | undefined;
let runtime: Runtime | undefined;
let tray: Tray | undefined;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => wm?.show());
  app.setAppUserModelId('com.confusedgamedev.agentoffice');
  app.whenReady().then(start);
}

async function start() {
  runtime = createRuntime({
    port: PORT,
    token: process.env.AGENT_OFFICE_TOKEN,
    debugHtml,
    onSnapshot: (s) => wm?.send(IPC.snapshot, s),
  });
  try {
    await runtime.start();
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

  globalShortcut.register('Control+Alt+O', () => wm?.toggleVisible());

  // Dev hooks: AGENT_OFFICE_MODE=full starts in full mode; AGENT_OFFICE_CAPTURE=<file.png> saves a
  // screenshot after AGENT_OFFICE_CAPTURE_DELAY ms (default 4000) and quits. Used to check rendering.
  if (process.env.AGENT_OFFICE_MODE === 'full') wm.win.webContents.once('did-finish-load', () => setTimeout(() => wm?.setMode('full'), 300));
  const capture = process.env.AGENT_OFFICE_CAPTURE;
  if (capture) {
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
  tray?.destroy();
});
