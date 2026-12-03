// Shared types for the state engine. See PRD §4 (states) and §10 (data contracts).
import type { Usage } from './usage.ts';

export type AgentState =
  | 'arriving'
  | 'idle'
  | 'thinking'
  | 'reading'
  | 'typing'
  | 'running'
  | 'delegating'
  | 'error'
  | 'raiseHand'
  | 'escalated'
  | 'dancing'
  | 'fistPump' // sub-agent finished
  | 'leaving';

export type AgentKind = 'session' | 'subagent';

/** A hook payload (or transcript observation) reduced to what the engine uses. */
export interface NormalizedEvent {
  sessionId: string;
  agentId?: string;
  agentType?: string;
  source: 'hook' | 'transcript';
  type: string; // hook_event_name
  tool?: string;
  cwd: string;
  ts: number;
  detail: EventDetail;
}

export interface EventDetail {
  toolUseId?: string;
  toolInput?: unknown;
  notificationType?: string;
  message?: string;
  sessionSource?: string; // SessionStart.source
  endReason?: string; // SessionEnd.reason
  lastAssistantMessage?: string;
  prompt?: string;
  model?: string;
  error?: string;
  isInterrupt?: boolean;
  durationMs?: number;
  permissionMode?: string;
  transcriptPath?: string;
}

export interface ToolCall {
  tool: string;
  summary: string;
  startedAt: number;
  endedAt?: number;
  ok?: boolean;
}

export interface Todo {
  content: string;
  status: string;
}

/** One agent as the renderer sees it (PRD §10 snapshot, plus extras for the inspect panel). */
export interface AgentView {
  id: string;
  parentId?: string;
  kind: AgentKind;
  label: string;
  colour: string;
  deskId: number | null;
  cubicleId: number | null; // sub-agents; null + kind subagent = standing at the shared table
  state: AgentState;
  asleep: boolean;
  /** Idle or done with no activity for a while: standing at the water cooler (PRD §4 On break). */
  onBreak: boolean;
  tool?: string;
  taskSummary?: string;
  title?: string;
  todos?: Todo[];
  since: number;
  sessionId: string;
  agentType?: string;
  cwd: string;
  model?: string;
  contextTokens?: number;
  permissionMode?: string;
  recentTools: ToolCall[];
}

export interface Snapshot {
  version: number;
  at: number;
  agents: AgentView[];
  counts: { raiseHand: number; dancing: number; working: number };
  /** Plan usage for the receptionist's card (status line `rate_limits`); absent until reported. */
  usage?: Usage;
}

export interface TranscriptInfo {
  model?: string;
  contextTokens?: number;
  title?: string;
  /** The file grew: counts as activity for staleness. */
  grew: boolean;
}
