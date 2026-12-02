// Window manager (PRD §5.5, §10 Windows specifics). One frameless, transparent window that switches
// between widget mode (small, always on top, click-through outside the diorama) and full mode.
// Transparency can't change after creation, so full mode keeps it and the renderer paints an opaque background.
import { BrowserWindow, screen } from 'electron';
import { IPC, type WindowMode } from '../shared/ipc.ts';

const WIDGET = { width: 360, height: 240, margin: 16 };
const FULL = { width: 1280, height: 800 };

export class WindowManager {
  readonly win: BrowserWindow;
  mode: WindowMode = 'widget';
  private interactive = false;

  constructor(preloadPath: string, load: (win: BrowserWindow) => void) {
    this.win = new BrowserWindow({
      ...this.widgetBounds(),
      frame: false,
      transparent: true,
      hasShadow: false,
      skipTaskbar: true,
      resizable: false,
      maximizable: false,
      alwaysOnTop: true,
      show: false,
      title: 'Agent Office',
      backgroundColor: '#00000000',
      webPreferences: { preload: preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    this.win.setAlwaysOnTop(true, 'floating');
    this.win.setIgnoreMouseEvents(true, { forward: true });
    this.win.once('ready-to-show', () => this.win.showInactive());
    load(this.win);
  }

  send(channel: string, payload: unknown) {
    if (!this.win.isDestroyed()) this.win.webContents.send(channel, payload);
  }

  /** Widget mode only: capture the mouse while it's over the diorama. */
  setInteractive(on: boolean) {
    if (this.mode !== 'widget' || on === this.interactive) return;
    this.interactive = on;
    if (on) this.win.setIgnoreMouseEvents(false);
    else this.win.setIgnoreMouseEvents(true, { forward: true });
  }

  setMode(mode: WindowMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    const w = this.win;
    if (mode === 'full') {
      const area = screen.getDisplayMatching(w.getBounds()).workArea;
      const width = Math.min(FULL.width, area.width);
      const height = Math.min(FULL.height, area.height);
      w.setIgnoreMouseEvents(false);
      w.setAlwaysOnTop(false);
      w.setSkipTaskbar(false);
      w.setResizable(true);
      w.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height });
      w.show();
      w.focus();
    } else {
      if (w.isFullScreen()) w.setFullScreen(false);
      w.setResizable(false);
      w.setBounds(this.widgetBounds());
      w.setAlwaysOnTop(true, 'floating');
      w.setSkipTaskbar(true);
      this.interactive = false;
      w.setIgnoreMouseEvents(true, { forward: true });
    }
    this.send(IPC.mode, mode);
  }

  toggleFullscreen() {
    if (this.mode === 'full') this.win.setFullScreen(!this.win.isFullScreen());
  }

  toggleVisible() {
    if (this.win.isVisible()) this.win.hide();
    else if (this.mode === 'widget') this.win.showInactive();
    else this.win.show();
  }

  show() {
    if (this.mode === 'widget') this.win.showInactive();
    else this.win.show();
  }

  /** Docked to the bottom-right of the primary display (dock corner setting comes in M6). */
  private widgetBounds() {
    const area = screen.getPrimaryDisplay().workArea;
    return {
      x: area.x + area.width - WIDGET.width - WIDGET.margin,
      y: area.y + area.height - WIDGET.height - WIDGET.margin,
      width: WIDGET.width,
      height: WIDGET.height,
    };
  }
}
