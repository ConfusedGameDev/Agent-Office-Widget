// Tray (PRD §3): show/hide, full office, dock corner, opacity, sounds, start at login, hooks, quit.
// The menu is rebuilt from the settings whenever they change, so checkmarks never go stale.
import { Menu, Tray, nativeImage, shell, type MenuItemConstructorOptions } from 'electron';
import { DOCK_CORNERS, OPACITIES, type DockCorner, type Settings } from '../shared/ipc.ts';
import { displayLabel, resolveDisplay, type DisplayInfo } from '../core/dock.ts';

/** A 16×16 CRT-monitor glyph drawn as raw BGRA pixels, so no image file is needed. */
function monitorIcon(casing = [242, 140, 40]) {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  const px = (x: number, y: number, [r, g, b]: number[], a = 255) => {
    const i = (y * size + x) * 4;
    buf[i] = b;
    buf[i + 1] = g;
    buf[i + 2] = r;
    buf[i + 3] = a;
  };
  const screenCol = [30, 34, 40];
  const face = [120, 230, 200];
  for (let y = 1; y <= 12; y++)
    for (let x = 1; x <= 14; x++) {
      const corner = (x === 1 || x === 14) && (y === 1 || y === 12);
      if (!corner) px(x, y, casing);
    }
  for (let y = 3; y <= 10; y++) for (let x = 3; x <= 12; x++) px(x, y, screenCol);
  for (const [x, y] of [[5, 5], [5, 6], [10, 5], [10, 6], [6, 8], [7, 9], [8, 9], [9, 8]]) px(x, y, face);
  for (let x = 6; x <= 9; x++) px(x, 13, casing);
  for (let x = 4; x <= 11; x++) px(x, 14, casing);
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

export interface TrayActions {
  toggleVisible(): void;
  openFull(): void;
  quit(): void;
  /** Change settings (saved and applied by main). */
  change(s: Partial<Settings>): void;
  /** Start at login only works for the installed app (a dev run would register electron.exe). */
  canStartAtLogin: boolean;
  /** Connected monitors, left to right. */
  displays(): DisplayInfo[];
  /** The dock-cycling shortcut, if one registered (shown in the menu). */
  dockKey(): string | undefined;
  /** One line for the menu, e.g. "Hooks: on (15/15) · status line: ours". */
  hookSummary(): string;
  installHooks(): void;
  uninstallHooks(): void;
  debugUrl: string;
}

const DOCK_LABEL: Record<DockCorner, string> = {
  'bottom-right': 'Bottom right',
  'bottom-left': 'Bottom left',
  'top-right': 'Top right',
  'top-left': 'Top left',
};

/** Only with more than one monitor; the current one is the saved one, or the primary if it's gone. */
function monitorMenu(a: TrayActions, s: Settings): MenuItemConstructorOptions[] {
  const displays = a.displays();
  if (displays.length < 2) return [];
  const current = resolveDisplay(displays, s.monitor);
  return [
    {
      label: 'Monitor',
      submenu: displays.map((d, i) => ({ label: displayLabel(d, i), type: 'radio', checked: d.id === current.id, click: () => a.change({ monitor: d.id }) })),
    },
  ];
}

function menu(a: TrayActions, s: Settings): Menu {
  const items: MenuItemConstructorOptions[] = [
    { label: 'Show / Hide\tCtrl+Alt+O', click: a.toggleVisible },
    { label: 'Open full office', click: a.openFull },
    { type: 'separator' },
    {
      label: a.dockKey() ? `Dock corner\t${a.dockKey()}` : 'Dock corner',
      submenu: DOCK_CORNERS.map((c) => ({ label: DOCK_LABEL[c], type: 'radio', checked: s.dock === c, click: () => a.change({ dock: c }) })),
    },
    ...monitorMenu(a, s),
    {
      label: 'Opacity',
      submenu: OPACITIES.map((o) => ({ label: `${Math.round(o * 100)} %`, type: 'radio', checked: s.opacity === o, click: () => a.change({ opacity: o }) })),
    },
    { label: 'Sounds', type: 'checkbox', checked: s.sounds, click: () => a.change({ sounds: !s.sounds }) },
    {
      label: a.canStartAtLogin ? 'Start at login' : 'Start at login (installed app only)',
      type: 'checkbox',
      checked: s.startAtLogin,
      enabled: a.canStartAtLogin,
      click: () => a.change({ startAtLogin: !s.startAtLogin }),
    },
    { type: 'separator' },
    { label: a.hookSummary(), enabled: false },
    { label: 'Install / repair hooks', click: a.installHooks },
    { label: 'Uninstall hooks…', click: a.uninstallHooks },
    { type: 'separator' },
    { label: 'State debug page', click: () => shell.openExternal(a.debugUrl) },
    { type: 'separator' },
    { label: 'Quit Agent Office', click: a.quit },
  ];
  return Menu.buildFromTemplate(items);
}

let icons: { normal: Electron.NativeImage; alert: Electron.NativeImage } | undefined;
const getIcons = () => (icons ??= { normal: monitorIcon(), alert: monitorIcon([224, 52, 42]) });
let flash: ReturnType<typeof setInterval> | undefined;

/** Flash the icon (red/normal every 0.5 s) while any agent is escalated (PRD §3). */
export function setTrayAlert(tray: Tray, on: boolean) {
  if (on === (flash !== undefined) || tray.isDestroyed()) return;
  const { normal, alert } = getIcons();
  if (on) {
    let red = false;
    flash = setInterval(() => {
      red = !red;
      if (!tray.isDestroyed()) tray.setImage(red ? alert : normal);
    }, 500);
  } else {
    clearInterval(flash);
    flash = undefined;
    tray.setImage(normal);
  }
}

export function createTray(a: TrayActions, s: Settings): { tray: Tray; update(s: Settings): void } {
  const tray = new Tray(getIcons().normal);
  tray.setToolTip('Agent Office (Ctrl+Alt+O)');
  tray.setContextMenu(menu(a, s));
  tray.on('click', a.toggleVisible);
  // Rebuilt on every open as well, so the hook line is current (the file can change outside the app).
  let last = s;
  tray.on('right-click', () => tray.setContextMenu(menu(a, last)));
  return {
    tray,
    update: (next) => {
      last = next;
      if (!tray.isDestroyed()) tray.setContextMenu(menu(a, next));
    },
  };
}
