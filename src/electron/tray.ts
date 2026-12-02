// Minimal tray (PRD §3). Full menu (dock corner, opacity, sounds, hooks...) comes in M6.
import { Menu, Tray, nativeImage, shell } from 'electron';

/** A 16×16 CRT-monitor glyph drawn as raw BGRA pixels, so no image file is needed. */
function monitorIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  const px = (x: number, y: number, [r, g, b]: number[], a = 255) => {
    const i = (y * size + x) * 4;
    buf[i] = b;
    buf[i + 1] = g;
    buf[i + 2] = r;
    buf[i + 3] = a;
  };
  const casing = [242, 140, 40];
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
  debugUrl: string;
}

export function createTray(a: TrayActions): Tray {
  const tray = new Tray(monitorIcon());
  tray.setToolTip('Agent Office (Ctrl+Alt+O)');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show / Hide\tCtrl+Alt+O', click: a.toggleVisible },
      { label: 'Open full office', click: a.openFull },
      { label: 'State debug page', click: () => shell.openExternal(a.debugUrl) },
      { type: 'separator' },
      { label: 'Quit Agent Office', click: a.quit },
    ]),
  );
  tray.on('click', a.toggleVisible);
  return tray;
}
