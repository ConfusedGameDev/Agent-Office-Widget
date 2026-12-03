// Settings validation, pure (src/electron/settings.ts reads and writes the file).
// Unknown or malformed values fall back to the defaults, so a hand-edited file can't break start-up.
import { DEFAULT_SETTINGS, DOCK_CORNERS, OPACITIES, type DockCorner, type Settings } from '../shared/ipc.ts';

export function sanitizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  return {
    sounds: typeof r.sounds === 'boolean' ? r.sounds : DEFAULT_SETTINGS.sounds,
    dock: DOCK_CORNERS.includes(r.dock as DockCorner) ? (r.dock as DockCorner) : DEFAULT_SETTINGS.dock,
    monitor: typeof r.monitor === 'number' && Number.isFinite(r.monitor) ? r.monitor : DEFAULT_SETTINGS.monitor,
    opacity: OPACITIES.includes(r.opacity as number) ? (r.opacity as number) : DEFAULT_SETTINGS.opacity,
    startAtLogin: typeof r.startAtLogin === 'boolean' ? r.startAtLogin : DEFAULT_SETTINGS.startAtLogin,
    hooksAsked: typeof r.hooksAsked === 'boolean' ? r.hooksAsked : DEFAULT_SETTINGS.hooksAsked,
  };
}
