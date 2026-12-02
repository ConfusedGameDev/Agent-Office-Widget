// Turn a raw Claude Code hook payload into a NormalizedEvent. Unknown fields are ignored (PRD §12).
import type { NormalizedEvent } from './types.ts';

const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

export function normalizeHook(raw: unknown, now: number): NormalizedEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const sessionId = str(p.session_id);
  const type = str(p.hook_event_name);
  if (!sessionId || !type) return null;
  return {
    sessionId,
    agentId: str(p.agent_id),
    agentType: str(p.agent_type),
    source: 'hook',
    type,
    tool: str(p.tool_name),
    cwd: str(p.cwd) ?? '',
    ts: now,
    detail: {
      toolUseId: str(p.tool_use_id),
      toolInput: p.tool_input,
      notificationType: str(p.notification_type),
      message: str(p.message),
      sessionSource: str(p.source),
      endReason: str(p.reason),
      lastAssistantMessage: typeof p.last_assistant_message === 'string' ? p.last_assistant_message : undefined,
      prompt: str(p.prompt),
      model: str(p.model),
      error: str(p.error),
      isInterrupt: p.is_interrupt === true,
      durationMs: typeof p.duration_ms === 'number' ? p.duration_ms : undefined,
      permissionMode: str(p.permission_mode),
      transcriptPath: str(p.transcript_path),
    },
  };
}

/** Stable key for matching a PermissionRequest (no tool_use_id) to the PreToolUse it belongs to. */
export function inputKey(tool: string | undefined, input: unknown): string {
  return `${tool ?? ''}:${stableStringify(input)}`;
}

function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'undefined';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`;
}

/** One-line description of a tool call for the inspect panel. */
export function summarizeTool(tool: string, input: unknown): string {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const pick = i.command ?? i.file_path ?? i.path ?? i.pattern ?? i.url ?? i.query ?? i.description ?? i.prompt;
  const text = typeof pick === 'string' ? pick : '';
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > 80 ? `${oneLine.slice(0, 77)}...` : oneLine;
}
