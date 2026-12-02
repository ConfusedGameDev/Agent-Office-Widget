// The state engine (PRD §4, §5.3). Pure and clock-injected: ingest(event, now), tick(now), snapshot(now).
//
// Each agent has two layers, which gives PRD §4's priority rule
// (Escalated > Raise hand > Dancing > Error > working > Thinking > Idle) directly:
//   attention: open asks (raise hand / escalated), dancing, a short error flash
//   activity:  the most recently started in-flight tool, else thinking (turn running) or idle
//
// Asks are keyed by tool_use_id so parallel tools can't lower a hand raised for another tool.
// PermissionRequest has no tool_use_id, so it is matched to the in-flight tool with the same name + input.
import { DeskPool, DESK_COLOURS } from './desks.ts';
import { inputKey, summarizeTool } from './normalize.ts';
import { endsWithQuestion } from './question.ts';
import type { AgentKind, AgentState, AgentView, NormalizedEvent, Snapshot, ToolCall, Todo, TranscriptInfo } from './types.ts';

export interface EngineOptions {
  /** A `SessionStart:startup` only appears after this long (or its first real event): hides resume-picker ghosts. */
  arrivalDebounceMs: number;
  /** How long a new agent shows as arriving (walking in). */
  arriveMs: number;
  /** Fixed error flash, long enough for the 1.5 s head-scratch clip. */
  errorMs: number;
  fistPumpMs: number;
  /** Walking out before the agent is removed and its desk freed. */
  leaveMs: number;
  /** After `SessionEnd reason: clear`, wait this long for the new session id before leaving. */
  clearHandoverMs: number;
  /** No events and no transcript growth for this long: asleep (PRD §4 staleness). */
  staleMs: number;
  /** Idle (or dancing, unacknowledged) with no activity this long: goes on break at the water cooler. */
  breakMs: number;
  recentTools: number;
}

export const DEFAULT_OPTIONS: EngineOptions = {
  arrivalDebounceMs: 10_000,
  arriveMs: 3_000,
  errorMs: 2_000,
  fistPumpMs: 1_500,
  leaveMs: 6_000,
  clearHandoverMs: 10_000,
  staleMs: 30 * 60_000,
  breakMs: 2 * 60_000,
  recentTools: 10,
};

type Activity = 'reading' | 'typing' | 'running' | 'delegating' | 'thinking';

interface InFlight {
  toolUseId: string;
  tool: string;
  category: Activity;
  key: string;
  startedAt: number;
  /** For Agent/Task tools: its sub-agent has started, so the parent just waits. */
  spawned: boolean;
}

interface Agent {
  id: string;
  kind: AgentKind;
  parentId?: string;
  sessionId: string;
  subagentId?: string;
  agentType?: string;
  cwd: string;
  label: string;
  colour: string;
  deskId: number | null;
  cubicleId: number | null;
  visibleAt: number;
  lastActivityAt: number;
  turnActive: boolean;
  inFlight: Map<string, InFlight>;
  /** Open questions for the user: tool_use_id, 'notify' (no tool known) or 'question' (Stop ended with ?). */
  asks: Set<string>;
  escalated: boolean;
  dancing: boolean;
  errorUntil: number;
  finishedAt?: number;
  leavingAt?: number;
  clearingUntil?: number;
  taskSummary?: string;
  title?: string;
  model?: string;
  contextTokens?: number;
  permissionMode?: string;
  todos?: Todo[];
  transcriptPath?: string;
  recentTools: (ToolCall & { id?: string })[];
  shown: AgentState | null;
  onBreak: boolean;
  since: number;
}

const READING = new Set(['Read', 'Grep', 'Glob', 'LS', 'WebFetch', 'WebSearch', 'NotebookRead', 'ToolSearch']);
const TYPING = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const RUNNING = new Set(['Bash', 'PowerShell', 'BashOutput', 'KillShell', 'Monitor']);
const DELEGATING = new Set(['Agent', 'Task']);
/** Tools that put a question in front of the user as soon as they start. */
const ASK_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);
const ASK_NOTIFICATIONS = new Set(['permission_prompt', 'elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input']);

export function categorize(tool: string | undefined): Activity {
  if (!tool) return 'thinking';
  if (READING.has(tool)) return 'reading';
  if (TYPING.has(tool)) return 'typing';
  if (RUNNING.has(tool) || tool.startsWith('mcp__')) return 'running';
  if (DELEGATING.has(tool)) return 'delegating';
  return 'thinking';
}

const basename = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
const normCwd = (cwd: string) => cwd.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const truncate = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 3)}...` : t;
};

export class StateEngine {
  readonly opts: EngineOptions;
  private agents = new Map<string, Agent>();
  private bySession = new Map<string, string>();
  private bySubagent = new Map<string, string>();
  private desks = new DeskPool();
  private dirty = false;
  version = 0;

  constructor(opts: Partial<EngineOptions> = {}) {
    this.opts = { ...DEFAULT_OPTIONS, ...opts };
  }

  // ---------------------------------------------------------------- events

  ingest(ev: NormalizedEvent, now: number): void {
    this.dirty = true;
    switch (ev.type) {
      case 'SessionStart': return this.onSessionStart(ev, now);
      case 'SessionEnd': return this.onSessionEnd(ev, now);
      case 'SubagentStop': return this.onSubagentStop(ev, now);
    }

    const session = this.sessionFor(ev, now, now);
    session.visibleAt = Math.min(session.visibleAt, now); // first real event: a pending session is real
    session.lastActivityAt = now;
    if (!ev.agentId) {
      if (ev.detail.permissionMode) session.permissionMode = ev.detail.permissionMode;
      if (ev.detail.transcriptPath) session.transcriptPath = ev.detail.transcriptPath;
    }

    switch (ev.type) {
      case 'UserPromptSubmit':
        session.turnActive = true;
        session.asks.clear();
        session.escalated = false;
        session.dancing = false;
        if (ev.detail.prompt) session.taskSummary = truncate(ev.detail.prompt, 140);
        break;

      case 'PreToolUse': {
        const target = this.targetFor(ev, session, now);
        session.asks.delete('notify');
        session.asks.delete('question');
        if (!ev.agentId) {
          session.turnActive = true;
          session.dancing = false;
        }
        const id = ev.detail.toolUseId ?? `anon-${now}-${Math.random()}`;
        target.inFlight.set(id, {
          toolUseId: id,
          tool: ev.tool ?? '?',
          category: categorize(ev.tool),
          key: inputKey(ev.tool, ev.detail.toolInput),
          startedAt: now,
          spawned: false,
        });
        if (ev.tool && ASK_TOOLS.has(ev.tool)) session.asks.add(id);
        if (ev.tool === 'TodoWrite') target.todos = parseTodos(ev.detail.toolInput) ?? target.todos;
        target.recentTools.push({ id, tool: ev.tool ?? '?', summary: summarizeTool(ev.tool ?? '', ev.detail.toolInput), startedAt: now });
        if (target.recentTools.length > this.opts.recentTools) target.recentTools.shift();
        break;
      }

      case 'PostToolUse':
      case 'PostToolUseFailure': {
        const target = this.targetFor(ev, session, now);
        const id = ev.detail.toolUseId;
        if (id) {
          target.inFlight.delete(id);
          session.asks.delete(id);
        }
        session.asks.delete('notify');
        const failed = ev.type === 'PostToolUseFailure';
        const call = id ? target.recentTools.find((t) => t.id === id) : undefined;
        if (call) {
          call.endedAt = now;
          call.ok = !failed;
        }
        if (failed && ev.detail.isInterrupt && !ev.agentId) {
          // The user pressed Esc: the turn is over, and Stop may not follow.
          session.turnActive = false;
          session.inFlight.clear();
        } else {
          if (failed) target.errorUntil = now + this.opts.errorMs;
          if (!ev.agentId) session.turnActive = true; // also covers sessions first seen mid-turn
        }
        break;
      }

      case 'PermissionRequest': {
        const target = this.targetFor(ev, session, now);
        const key = inputKey(ev.tool, ev.detail.toolInput);
        const matches = [...target.inFlight.values()].filter((f) => f.key === key).sort((a, b) => b.startedAt - a.startedAt);
        if (!matches.length) session.asks.add('notify');
        else {
          const open = matches.find((f) => !session.asks.has(f.toolUseId));
          if (open) session.asks.add(open.toolUseId);
        }
        break;
      }

      case 'Notification': {
        const t = ev.detail.notificationType;
        if (t === 'idle_prompt') {
          // Fires ~60 s after every finished turn: only escalates a raised hand.
          if (session.asks.size) session.escalated = true;
        } else if (t && ASK_NOTIFICATIONS.has(t) && !session.asks.size) {
          session.asks.add('notify');
        }
        break;
      }

      case 'Elicitation':
        session.asks.add('notify');
        break;

      case 'Stop': {
        if (ev.agentId) break; // a teammate's turn, not this session's
        session.turnActive = false;
        session.inFlight.clear();
        session.asks.clear();
        session.escalated = false;
        if (endsWithQuestion(ev.detail.lastAssistantMessage)) session.asks.add('question');
        else session.dancing = true;
        break;
      }

      case 'StopFailure':
        session.turnActive = false;
        session.inFlight.clear();
        session.errorUntil = now + this.opts.errorMs;
        break;

      case 'SubagentStart': {
        if (!ev.agentId) break;
        this.internFor(ev, session, now);
        const waiting = [...session.inFlight.values()]
          .filter((f) => f.category === 'delegating' && !f.spawned)
          .sort((a, b) => b.startedAt - a.startedAt)[0];
        if (waiting) waiting.spawned = true;
        break;
      }
    }
  }

  private onSessionStart(ev: NormalizedEvent, now: number) {
    const src = ev.detail.sessionSource;
    if (src === 'clear' && !this.bySession.has(ev.sessionId)) {
      const prev = [...this.agents.values()].find(
        (a) => a.kind === 'session' && a.clearingUntil !== undefined && normCwd(a.cwd) === normCwd(ev.cwd),
      );
      if (prev) {
        // Same worker, fresh conversation: keep desk and character, reset the turn.
        this.bySession.delete(prev.sessionId);
        this.bySession.set(ev.sessionId, prev.id);
        prev.sessionId = ev.sessionId;
        prev.clearingUntil = undefined;
        prev.turnActive = false;
        prev.inFlight.clear();
        prev.asks.clear();
        prev.escalated = false;
        prev.dancing = false;
        prev.taskSummary = prev.title = prev.todos = prev.contextTokens = undefined;
        prev.transcriptPath = ev.detail.transcriptPath;
        prev.lastActivityAt = now;
        return;
      }
    }
    const visibleAt = src === 'startup' ? now + this.opts.arrivalDebounceMs : now;
    const a = this.sessionFor(ev, now, visibleAt);
    a.lastActivityAt = now;
    if (src !== 'startup') a.visibleAt = Math.min(a.visibleAt, now);
    if (a.leavingAt !== undefined || a.clearingUntil !== undefined) {
      // e.g. exited and resumed before the walk-out finished: turn around.
      a.leavingAt = undefined;
      a.clearingUntil = undefined;
    }
    if (ev.detail.model) a.model = ev.detail.model;
    if (ev.detail.transcriptPath) a.transcriptPath = ev.detail.transcriptPath;
  }

  private onSessionEnd(ev: NormalizedEvent, now: number) {
    const id = this.bySession.get(ev.sessionId);
    const a = id ? this.agents.get(id) : undefined;
    if (!a) return;
    const reason = ev.detail.endReason;
    if (reason === 'resume' || now < a.visibleAt) {
      this.remove(a); // resume-picker ghost, or never shown: vanish without animating
    } else if (reason === 'clear') {
      a.clearingUntil = now + this.opts.clearHandoverMs;
      a.turnActive = false;
      a.inFlight.clear();
      a.asks.clear();
      a.dancing = false;
      this.forInterns(a, (i) => this.startLeaving(i, now));
    } else {
      this.startLeaving(a, now);
    }
  }

  private onSubagentStop(ev: NormalizedEvent, now: number) {
    // Start-less SubagentStops come from Claude Code's internal helpers: ignore them (M0).
    const id = ev.agentId ? this.bySubagent.get(ev.agentId) : undefined;
    const intern = id ? this.agents.get(id) : undefined;
    if (!intern || intern.finishedAt !== undefined) return;
    intern.finishedAt = now;
    intern.inFlight.clear();
    const parent = intern.parentId ? this.agents.get(intern.parentId) : undefined;
    if (parent) parent.lastActivityAt = now;
  }

  /** Transcript watcher results for a session. */
  transcript(sessionId: string, info: TranscriptInfo, now: number) {
    const id = this.bySession.get(sessionId);
    const a = id ? this.agents.get(id) : undefined;
    if (!a) return;
    if (info.model) a.model = info.model;
    if (info.title) a.title = info.title;
    if (info.contextTokens !== undefined) a.contextTokens = info.contextTokens;
    if (info.grew) a.lastActivityAt = now;
    this.dirty = true;
  }

  /** The user clicked the character: stop the dance (PRD §3). */
  acknowledge(agentId: string, now: number): boolean {
    const a = this.agents.get(agentId);
    if (!a) return false;
    a.dancing = false;
    a.lastActivityAt = now;
    this.dirty = true;
    return true;
  }

  /** Transcript paths to tail, by session id. */
  transcripts(): Map<string, string> {
    const m = new Map<string, string>();
    for (const a of this.agents.values()) if (a.kind === 'session' && a.transcriptPath) m.set(a.sessionId, a.transcriptPath);
    return m;
  }

  // ---------------------------------------------------------------- time

  /** Advance timers and recompute shown states. Returns true if anything visible changed. */
  tick(now: number): boolean {
    for (const a of [...this.agents.values()]) {
      if (a.kind === 'subagent' && a.finishedAt !== undefined && a.leavingAt === undefined && now >= a.finishedAt + this.opts.fistPumpMs) {
        a.leavingAt = a.finishedAt + this.opts.fistPumpMs;
      }
      if (a.clearingUntil !== undefined && now >= a.clearingUntil) {
        a.clearingUntil = undefined;
        this.startLeaving(a, now);
      }
      if (a.leavingAt !== undefined && now >= a.leavingAt + this.opts.leaveMs) {
        this.remove(a);
        this.dirty = true;
        continue;
      }
      const brk = this.isOnBreak(a, now);
      if (brk !== a.onBreak) {
        a.onBreak = brk;
        this.dirty = true;
      }
      const s = this.computeState(a, now);
      if (s !== a.shown) {
        a.shown = s;
        a.since = now;
        this.dirty = true;
      }
    }
    const changed = this.dirty;
    if (changed) this.version++;
    this.dirty = false;
    return changed;
  }

  private computeState(a: Agent, now: number): AgentState | null {
    if (now < a.visibleAt) return null;
    if (a.leavingAt !== undefined) return 'leaving';
    const arriving = now < a.visibleAt + this.opts.arriveMs;
    if (a.kind === 'subagent') {
      if (a.finishedAt !== undefined) return 'fistPump';
      if (arriving) return 'arriving';
      if (a.errorUntil > now) return 'error';
      return this.activity(a) ?? 'thinking';
    }
    if (a.asks.size) return a.escalated ? 'escalated' : 'raiseHand';
    if (this.isAsleep(a, now)) return 'idle';
    if (a.dancing) return 'dancing';
    if (a.errorUntil > now) return 'error';
    if (arriving) return 'arriving';
    return this.activity(a) ?? (a.turnActive ? 'thinking' : 'idle');
  }

  private activity(a: Agent): AgentState | null {
    let latest: InFlight | undefined;
    for (const f of a.inFlight.values()) if (!latest || f.startedAt >= latest.startedAt) latest = f;
    if (!latest) return null;
    if (latest.category === 'delegating' && latest.spawned) return 'thinking';
    return latest.category;
  }

  private isOnBreak(a: Agent, now: number) {
    if (a.kind !== 'session' || a.leavingAt !== undefined || this.isAsleep(a, now)) return false;
    if (a.shown !== 'idle' && a.shown !== 'dancing') return false;
    return now - a.lastActivityAt > this.opts.breakMs;
  }

  private isAsleep(a: Agent, now: number) {
    return a.kind === 'session' && !a.asks.size && now - a.lastActivityAt > this.opts.staleMs;
  }

  // ---------------------------------------------------------------- output

  snapshot(now: number): Snapshot {
    const views: AgentView[] = [];
    const counts = { raiseHand: 0, dancing: 0, working: 0 };
    const sessions = [...this.agents.values()].filter((a) => a.kind === 'session' && a.shown);
    sessions.sort((x, y) => (x.deskId ?? 99) - (y.deskId ?? 99));
    const interns = [...this.agents.values()].filter((a) => a.kind === 'subagent' && a.shown);
    for (const s of sessions) {
      views.push(this.view(s, now));
      for (const i of interns.filter((i) => i.parentId === s.id)) views.push(this.view(i, now));
    }
    for (const v of views) {
      if (v.state === 'raiseHand' || v.state === 'escalated') counts.raiseHand++;
      else if (v.state === 'dancing') counts.dancing++;
      else if (['thinking', 'reading', 'typing', 'running', 'delegating'].includes(v.state)) counts.working++;
    }
    return { version: this.version, at: now, agents: views, counts };
  }

  private view(a: Agent, now: number): AgentView {
    let tool: string | undefined;
    for (const f of a.inFlight.values()) tool = f.tool;
    return {
      id: a.id,
      parentId: a.parentId,
      kind: a.kind,
      label: a.label,
      colour: a.colour,
      deskId: a.deskId,
      cubicleId: a.cubicleId,
      state: a.shown ?? 'idle',
      asleep: this.isAsleep(a, now),
      onBreak: a.onBreak,
      tool,
      taskSummary: a.taskSummary,
      title: a.title,
      todos: a.todos,
      since: a.since,
      sessionId: a.sessionId,
      agentType: a.agentType,
      cwd: a.cwd,
      model: a.model,
      contextTokens: a.contextTokens,
      permissionMode: a.permissionMode,
      recentTools: a.recentTools.map(({ id: _id, ...t }) => t),
    };
  }

  // ---------------------------------------------------------------- bookkeeping

  private newAgent(fields: Pick<Agent, 'id' | 'kind' | 'sessionId' | 'cwd' | 'label'> & Partial<Agent>, now: number, visibleAt: number): Agent {
    const a: Agent = {
      deskId: null,
      cubicleId: null,
      colour: '#9aa0a6',
      visibleAt,
      lastActivityAt: now,
      onBreak: false,
      turnActive: false,
      inFlight: new Map(),
      asks: new Set(),
      escalated: false,
      dancing: false,
      errorUntil: 0,
      recentTools: [],
      shown: null,
      since: now,
      ...fields,
    };
    this.agents.set(a.id, a);
    return a;
  }

  private sessionFor(ev: NormalizedEvent, now: number, visibleAt: number): Agent {
    const known = this.bySession.get(ev.sessionId);
    if (known) return this.agents.get(known)!;
    const id = `s:${ev.sessionId}`;
    const desk = this.desks.takeDesk(id, ev.cwd);
    const a = this.newAgent(
      { id, kind: 'session', sessionId: ev.sessionId, cwd: ev.cwd, label: basename(ev.cwd), deskId: desk, colour: desk === null ? '#9aa0a6' : DESK_COLOURS[desk] },
      now,
      visibleAt,
    );
    this.bySession.set(ev.sessionId, id);
    return a;
  }

  private internFor(ev: NormalizedEvent, session: Agent, now: number): Agent {
    const known = this.bySubagent.get(ev.agentId!);
    if (known) {
      const a = this.agents.get(known)!;
      if (ev.agentType && !a.agentType) a.agentType = a.label = ev.agentType;
      return a;
    }
    const id = `a:${ev.agentId}`;
    const a = this.newAgent(
      {
        id,
        kind: 'subagent',
        parentId: session.id,
        sessionId: session.sessionId,
        subagentId: ev.agentId,
        agentType: ev.agentType,
        cwd: session.cwd,
        label: ev.agentType || 'intern',
        colour: session.colour,
        cubicleId: this.desks.takeCubicle(id, session.deskId),
      },
      now,
      now,
    );
    this.bySubagent.set(ev.agentId!, id);
    return a;
  }

  private targetFor(ev: NormalizedEvent, session: Agent, now: number): Agent {
    if (!ev.agentId) return session;
    const intern = this.internFor(ev, session, now);
    intern.lastActivityAt = now;
    return intern;
  }

  private forInterns(parent: Agent, fn: (a: Agent) => void) {
    for (const a of [...this.agents.values()]) if (a.parentId === parent.id) fn(a);
  }

  private startLeaving(a: Agent, now: number) {
    if (a.leavingAt === undefined) a.leavingAt = now;
    a.inFlight.clear();
    a.asks.clear();
    a.dancing = false;
    this.forInterns(a, (i) => this.startLeaving(i, now));
    this.dirty = true;
  }

  private remove(a: Agent) {
    this.forInterns(a, (i) => this.remove(i));
    this.agents.delete(a.id);
    if (this.bySession.get(a.sessionId) === a.id) this.bySession.delete(a.sessionId);
    if (a.subagentId && this.bySubagent.get(a.subagentId) === a.id) this.bySubagent.delete(a.subagentId);
    this.desks.releaseDesk(a.deskId, a.id);
    this.desks.releaseCubicle(a.cubicleId, a.id);
    this.dirty = true;
  }
}

function parseTodos(input: unknown): Todo[] | undefined {
  const todos = (input as { todos?: unknown })?.todos;
  if (!Array.isArray(todos)) return undefined;
  return todos
    .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object')
    .map((t) => ({ content: String(t.content ?? t.activeForm ?? ''), status: String(t.status ?? 'pending') }));
}
