// Plan usage for the receptionist's card (PRD §3, §5.7). Source: the `rate_limits` object in the JSON
// Claude Code gives a status line command (docs: code.claude.com/docs/en/statusline). The installed
// status line posts that JSON to /statusline. Documented windows: five_hour (current session) and
// seven_day (weekly, all models). Any other `seven_day_<model>` window is shown too, in case Claude Code
// adds per-model weekly limits; nothing is guessed. Windows are optional and vanish once they reset.
// Pure and clock-injected, like the engine.

export interface UsageWindow {
  key: string;
  label: string;
  /** 0–100, as reported. */
  usedPct: number;
  /** Epoch ms; undefined if not reported. */
  resetsAt?: number;
}

export interface Usage {
  windows: UsageWindow[];
  /** When the numbers were last reported (epoch ms). */
  updatedAt: number;
}

const LABELS: Record<string, string> = {
  five_hour: 'Current session',
  seven_day: 'Weekly (all models)',
};
/** Spend limits only exist behind a Claude apps gateway; not plan usage. */
const SKIP = new Set(['spend_limit']);

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function labelFor(key: string) {
  if (LABELS[key]) return LABELS[key];
  const model = key.match(/^seven_day_(.+)$/);
  if (model) return `Weekly (${model[1].split('_').map(cap).join(' ')})`;
  return cap(key.replace(/_/g, ' '));
}

/** Windows in a status line payload, in display order; undefined if it has no `rate_limits`. */
export function parseRateLimits(payload: unknown): UsageWindow[] | undefined {
  const rl = (payload as { rate_limits?: unknown } | null)?.rate_limits;
  if (!rl || typeof rl !== 'object') return undefined;
  const out: UsageWindow[] = [];
  for (const [key, w] of Object.entries(rl as Record<string, unknown>)) {
    if (SKIP.has(key) || !w || typeof w !== 'object') continue;
    const used = (w as { used_percentage?: unknown }).used_percentage;
    const resets = (w as { resets_at?: unknown }).resets_at;
    if (typeof used !== 'number' || !Number.isFinite(used)) continue;
    out.push({
      key,
      label: labelFor(key),
      usedPct: Math.min(100, Math.max(0, used)),
      resetsAt: typeof resets === 'number' && Number.isFinite(resets) ? resets * 1000 : undefined,
    });
  }
  const rank = (k: string) => (k === 'five_hour' ? 0 : k === 'seven_day' ? 1 : 2);
  return out.sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key));
}

/** Latest report wins: every session shares the same account, so they report the same limits. */
export class UsageStore {
  private last: Usage | undefined;

  /** Returns true if the payload carried usage. */
  ingest(payload: unknown, now: number): boolean {
    const windows = parseRateLimits(payload);
    if (!windows) return false;
    this.last = { windows, updatedAt: now };
    return true;
  }

  /** Current usage with windows past their reset dropped; undefined if nothing was ever reported. */
  current(now: number): Usage | undefined {
    if (!this.last) return undefined;
    return { ...this.last, windows: this.last.windows.filter((w) => w.resetsAt === undefined || w.resetsAt > now) };
  }
}

/** The receptionist's icon (decided 2026-12-03): current-session use over 85 / 90 / 95 %. */
export type UsageLevel = 'warning' | 'alert' | 'nuclear';

export function usageLevel(u: Usage | undefined): UsageLevel | undefined {
  const pct = u?.windows.find((w) => w.key === 'five_hour')?.usedPct;
  if (pct === undefined) return undefined;
  if (pct > 95) return 'nuclear';
  if (pct > 90) return 'alert';
  if (pct > 85) return 'warning';
  return undefined;
}
