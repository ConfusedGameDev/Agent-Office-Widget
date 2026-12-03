// Window manager (PRD §5.5, §10 Windows specifics). One frameless, transparent window that switches
// between widget mode (small, always on top, click-through outside the diorama) and full mode.
// Transparency can't change after creation, so full mode keeps it and the renderer paints an opaque background.
import { app, BrowserWindow, screen } from 'electron';
import { IPC, type DockCorner, type WindowMode } from '../shared/ipc.ts';
import { resolveDisplay } from '../core/dock.ts';
import { log } from './log.ts';

const WIDGET = { width: 360, height: 240, margin: 16 };
const FULL = { width: 1280, height: 800 };

export class WindowManager {
  readonly win: BrowserWindow;
  mode: WindowMode = 'widget';
  private interactive = false;
  private dock: DockCorner;
  private monitor: number | null;
  private opacity: number;

  constructor(preloadPath: string, load: (win: BrowserWindow) => void, opts: { dock: DockCorner; monitor: number | null; opacity: number }) {
    this.dock = opts.dock;
    this.monitor = opts.monitor;
    this.opacity = opts.opacity;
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
      webPreferences: { preload: preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
    });
    this.placeWidget(); // again: created at the first monitor's scale (see placeWidget)
    this.win.setAlwaysOnTop(true, 'floating');
    this.win.setOpacity(this.opacity);
    this.win.setIgnoreMouseEvents(true, { forward: true });
    this.win.once('ready-to-show', () => this.win.showInactive());
    this.watchRenderer(load);
    load(this.win);
    // Monitors plugged in or out, resolution or taskbar changes: re-dock (falls back to the primary).
    const redock = () => {
      if (this.mode === 'widget' && !this.win.isDestroyed()) this.placeWidget();
    };
    screen.on('display-added', redock);
    screen.on('display-removed', redock);
    screen.on('display-metrics-changed', redock);
  }

  /** Log renderer errors and recover from renderer crashes (a crashed renderer leaves a blank widget). */
  private watchRenderer(load: (win: BrowserWindow) => void) {
    const wc = this.win.webContents;
    wc.on('console-message', (e) => {
      const { level, message } = e as unknown as { level: string; message: string };
      if (level === 'error' || level === 'warning' || message.startsWith('[sound]')) log(`[renderer ${level}]`, message);
    });
    wc.on('render-process-gone', (_e, details) => {
      log('[renderer gone]', details);
      if (details.reason !== 'clean-exit' && !this.win.isDestroyed()) setTimeout(() => load(this.win), 1000);
    });
    wc.on('unresponsive', () => log('[renderer unresponsive]'));
    wc.on('responsive', () => log('[renderer responsive again]'));
    app.on('child-process-gone', (_e, details) => {
      if (details.type === 'GPU') log('[gpu process gone]', details);
    });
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
      w.setOpacity(1);
      w.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height });
      w.show();
      w.focus();
    } else {
      if (w.isFullScreen()) w.setFullScreen(false);
      w.setResizable(false);
      this.placeWidget();
      w.setOpacity(this.opacity);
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

  /** Move the widget to a corner of a monitor (null = primary). */
  setDock(corner: DockCorner, monitor: number | null) {
    this.dock = corner;
    this.monitor = monitor;
    if (this.mode === 'widget') this.placeWidget();
  }

  /**
   * Set the widget bounds twice: moving between monitors with different scaling, Windows resizes the
   * window by the scale change on the first move; the second puts the size back.
   */
  private placeWidget() {
    const b = this.widgetBounds();
    this.win.setBounds(b);
    this.win.setBounds(b);
    log('[dock]', this.dock, 'monitor', this.monitor ?? 'primary', JSON.stringify(this.win.getBounds()));
  }

  /** Widget opacity (full mode stays solid). */
  setOpacity(o: number) {
    this.opacity = o;
    if (this.mode === 'widget') this.win.setOpacity(o);
  }

  /** Docked to a corner of the chosen monitor's work area (settings.dock, settings.monitor). */
  private widgetBounds() {
    const area = resolveDisplay(screen.getAllDisplays().map((d) => ({ ...d, primary: d.id === screen.getPrimaryDisplay().id })), this.monitor).workArea;
    const right = this.dock.endsWith('right');
    const bottom = this.dock.startsWith('bottom');
    return {
      x: right ? area.x + area.width - WIDGET.width - WIDGET.margin : area.x + WIDGET.margin,
      y: bottom ? area.y + area.height - WIDGET.height - WIDGET.margin : area.y + WIDGET.margin,
      width: WIDGET.width,
      height: WIDGET.height,
    };
  }
}
