// Our entries in Claude Code's user settings (PRD §5.1, §5.7), as pure transforms: settings object in,
// new settings object out. Used by the tray (src/electron/hooks.ts) and the CLI (tools/hooks.ts).
//
// - Async command hooks that post each event's stdin to /hook with curl. Async = never delays Claude
//   Code; curl fails silently when the widget is closed (http hooks print errors and can't be async).
// - A status line that posts its input to /statusline and prints nothing (plan usage). Added only if
//   there is no status line, so the user's own is never replaced.
// Our entries are recognised by their exact command, so anything else is never touched.

export const HOOK_EVENTS = [
  // PRD §5.1
  'SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure',
  'PermissionRequest', 'Notification', 'Stop', 'SubagentStart', 'SubagentStop',
  // seen in M0; the engine uses them
  'PermissionDenied', 'StopFailure', 'Elicitation', 'PreCompact',
] as const;

type Json = Record<string, unknown>;
interface HookCmd { type?: string; command?: string; url?: string; async?: boolean }
interface HookGroup { matcher?: string; hooks?: HookCmd[] }

export const hookCommand = (port: number) =>
  `curl.exe -s -m 2 -X POST -H "Content-Type: application/json" --data-binary @- http://127.0.0.1:${port}/hook`;
export const statusLineCommand = (port: number) =>
  `curl.exe -s -m 1 -X POST -H "Content-Type: application/json" --data-binary @- http://127.0.0.1:${port}/statusline`;

const isOurs = (g: HookGroup, port: number) =>
  Array.isArray(g?.hooks) &&
  g.hooks.some((h) => (h.type === 'http' && h.url === `http://127.0.0.1:${port}/hook`) || (h.type === 'command' && h.command === hookCommand(port)));
const statusIsOurs = (s: unknown, port: number) => (s as HookCmd | undefined)?.type === 'command' && (s as HookCmd).command === statusLineCommand(port);

export type StatusLineState = 'ours' | 'other' | 'none';

export interface HookStatus {
  /** Events that have our hook. */
  events: string[];
  /** Events we want that are missing it. */
  missing: string[];
  statusLine: StatusLineState;
}

export function hookStatus(settings: Json, port: number): HookStatus {
  const hooks = (settings.hooks ?? {}) as Record<string, HookGroup[]>;
  const events = HOOK_EVENTS.filter((ev) => (hooks[ev] ?? []).some((g) => isOurs(g, port)));
  return {
    events,
    missing: HOOK_EVENTS.filter((ev) => !events.includes(ev)),
    statusLine: statusIsOurs(settings.statusLine, port) ? 'ours' : settings.statusLine ? 'other' : 'none',
  };
}

export interface Change {
  settings: Json;
  /** Anything changed (write the file only then). */
  changed: boolean;
  /** One line for the user. */
  summary: string;
}

/** Add what's missing ("install" and "repair" are the same thing). */
export function installHooks(settings: Json, port: number): Change {
  const out = structuredClone(settings);
  const hooks = ((out.hooks ??= {}) as Record<string, HookGroup[]>);
  let added = 0;
  for (const ev of HOOK_EVENTS) {
    const groups = (hooks[ev] ??= []);
    if (groups.some((g) => isOurs(g, port))) continue;
    groups.push({ hooks: [{ type: 'command', command: hookCommand(port), async: true }] }); // no matcher = every tool
    added++;
  }
  let status: string;
  let statusAdded = false;
  if (!out.statusLine) {
    out.statusLine = { type: 'command', command: statusLineCommand(port), padding: 0 };
    status = 'status line installed';
    statusAdded = true;
  } else if (statusIsOurs(out.statusLine, port)) status = 'status line already there';
  else status = 'status line skipped (you have your own, so the usage card stays empty)';
  const summary = `${added ? `Hooks added on ${added} event(s)` : 'Hooks already installed'}; ${status}.`;
  return { settings: out, changed: added > 0 || statusAdded, summary };
}

/** Remove only our entries. */
export function uninstallHooks(settings: Json, port: number): Change {
  const out = structuredClone(settings);
  let removed = 0;
  const hooks = out.hooks as Record<string, HookGroup[]> | undefined;
  if (hooks) {
    for (const [ev, groups] of Object.entries(hooks)) {
      const kept = groups.filter((g) => !isOurs(g, port));
      removed += groups.length - kept.length;
      if (kept.length) hooks[ev] = kept;
      else delete hooks[ev];
    }
    if (!Object.keys(hooks).length) delete out.hooks;
  }
  const status = statusIsOurs(out.statusLine, port);
  if (status) delete out.statusLine;
  const summary = removed || status ? `Removed ${removed} hook(s)${status ? ' and the status line' : ''}.` : 'Nothing to remove.';
  return { settings: out, changed: removed > 0 || status, summary };
}
