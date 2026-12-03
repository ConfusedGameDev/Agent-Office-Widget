// What an agent is doing (PRD §3): clicking a Termi opens a small card over its head in the widget,
// or the inspect panel on the right in full mode. Built with DOM text nodes only (no innerHTML), since
// summaries and tool calls come from the agent's transcript.
import type { AgentView, ToolCall } from '../core/types.ts';
import type { Usage } from '../core/usage.ts';
import type { StaffId } from './staff.ts';
import type { WindowMode } from '../shared/ipc.ts';

const STATE_TEXT: Record<AgentView['state'], string> = {
  arriving: 'Arriving',
  idle: 'Idle',
  thinking: 'Thinking',
  reading: 'Reading',
  typing: 'Editing',
  running: 'Running',
  delegating: 'Delegating to interns',
  error: 'Hit an error',
  raiseHand: 'Needs your approval',
  escalated: 'Waiting for you',
  dancing: 'Done',
  fistPump: 'Done',
  leaving: 'Leaving',
};

/** Widget cards close this long after the cursor leaves the widget. */
const WIDGET_LINGER_MS = 4000;
const RECENT_TOOLS = 10;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string, ...kids: Node[]) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  e.append(...kids);
  return e;
}

export function stateLine(v: AgentView) {
  if (v.asleep) return 'Asleep';
  if (v.onBreak) return 'On break';
  const s = STATE_TEXT[v.state];
  return v.tool && (v.state === 'running' || v.state === 'reading' || v.state === 'typing' || v.state === 'raiseHand') ? `${s} · ${v.tool}` : s;
}

export function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** "in 2 h 10 min", or a weekday and time when it's more than a day away. */
export function resetText(at: number, now: number) {
  const ms = at - now;
  if (ms <= 0) return 'resetting';
  if (ms < 24 * 3600_000) return `resets in ${ago(ms)}`;
  return `resets ${new Date(at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`;
}

/** The receptionist's usage card (PRD §3): one bar per reported window, as reported. */
function usageNodes(u: Usage | undefined, now: number): Node[] {
  if (!u || !u.windows.length) {
    return [
      h('div', 'state', 'Usage not available'),
      h('div', 'hint', "It comes from Claude Code's status line and shows up after the next reply in any session."),
    ];
  }
  const out: Node[] = [];
  for (const w of u.windows) {
    const pct = Math.round(w.usedPct);
    const bar = h('div', 'bar');
    const fill = h('span');
    fill.style.width = `${w.usedPct}%`;
    if (w.usedPct >= 90) fill.className = 'hot';
    else if (w.usedPct >= 70) fill.className = 'warm';
    bar.append(fill);
    out.push(
      h('div', 'usage', undefined,
        h('div', 'row', undefined, h('b', '', w.label), h('span', 'pct', `${pct}% used`)),
        bar,
        h('div', 'when', w.resetsAt !== undefined ? resetText(w.resetsAt, now) : '')),
    );
  }
  out.push(h('div', 'hint', `Updated ${ago(now - u.updatedAt)} ago`));
  return out;
}

const STAFF_TITLE: Record<StaffId, string> = { receptionist: 'Receptionist', manager: 'Manager' };

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function todoLine(v: AgentView) {
  const todos = v.todos ?? [];
  if (!todos.length) return undefined;
  const done = todos.filter((t) => t.status === 'completed').length;
  const now = todos.find((t) => t.status === 'in_progress');
  return `${done}/${todos.length} todos${now ? ` · ${now.content}` : ''}`;
}

function toolRow(c: ToolCall, now: number) {
  const mark = c.endedAt === undefined ? '…' : c.ok === false ? '✗' : '✓';
  const row = h('li', c.ok === false ? 'bad' : '');
  row.append(h('span', 'mark', mark), h('b', '', c.tool), h('span', 'sum', c.summary ? ` ${c.summary}` : ''), h('span', 'when', ago(now - c.startedAt)));
  row.title = `${clock(c.startedAt)}  ${c.tool} ${c.summary}`;
  return row;
}

export class Details {
  private el: HTMLElement;
  private view: AgentView | undefined;
  private staff: StaffId | undefined;
  private usage: Usage | undefined;
  private mode: WindowMode = 'widget';
  private tick: ReturnType<typeof setInterval> | undefined;
  private linger: ReturnType<typeof setTimeout> | undefined;
  /** Called when the card opens or closes (the scene may need a redraw). */
  onChange: () => void = () => {};

  constructor(el: HTMLElement) {
    this.el = el;
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  /** The agent id, or `staff:<id>` for a staff card. */
  get id() {
    return this.view?.id ?? (this.staff && `staff:${this.staff}`);
  }

  open(v: AgentView) {
    this.staff = undefined;
    this.view = v;
    this.show();
  }

  openStaff(id: StaffId) {
    this.view = undefined;
    this.staff = id;
    this.show();
  }

  /** Latest plan usage from the snapshot (shown on the receptionist's card). */
  setUsage(u: Usage | undefined) {
    this.usage = u;
    if (this.staff === 'receptionist') this.render();
  }

  private show() {
    this.el.hidden = false;
    this.render();
    clearInterval(this.tick);
    this.tick = setInterval(() => this.render(), 1000); // elapsed times
    this.onChange();
  }

  close() {
    if (!this.view && !this.staff) return;
    this.view = undefined;
    this.staff = undefined;
    this.el.hidden = true;
    this.el.replaceChildren();
    clearInterval(this.tick);
    clearTimeout(this.linger);
    this.onChange();
  }

  setMode(m: WindowMode) {
    this.mode = m;
    this.el.classList.toggle('panel', m === 'full');
    if (this.view || this.staff) this.render();
  }

  /** A new snapshot: refresh, or close if the agent is gone. */
  update(agents: AgentView[]) {
    if (!this.view) return;
    const v = agents.find((a) => a.id === this.view!.id);
    if (!v || v.state === 'leaving') return this.close();
    this.view = v;
    this.render();
  }

  /** Widget mode: the cursor left or came back. Cards don't stay up on their own. */
  cursorInside(inside: boolean) {
    clearTimeout(this.linger);
    if (!inside && this.mode === 'widget' && (this.view || this.staff)) this.linger = setTimeout(() => this.close(), WIDGET_LINGER_MS);
  }

  /** Widget mode: put the card above the agent's head (screen px), kept inside the window. */
  place(head: { x: number; y: number } | null) {
    if ((!this.view && !this.staff) || this.mode !== 'widget') return;
    if (!head) {
      this.el.style.visibility = 'hidden';
      return;
    }
    const w = this.el.offsetWidth;
    const hgt = this.el.offsetHeight;
    const W = window.innerWidth;
    const H = window.innerHeight;
    let y = head.y - hgt - 10;
    if (y < 4) y = Math.min(H - hgt - 4, head.y + 24); // no room above: below the agent
    const x = Math.min(W - w - 4, Math.max(4, head.x - w / 2));
    this.el.style.left = `${Math.round(x)}px`;
    this.el.style.top = `${Math.round(Math.max(4, y))}px`;
    this.el.style.visibility = 'visible';
  }

  private closeButton() {
    const x = h('button', 'close', '×');
    x.type = 'button';
    x.title = 'Close (Esc)';
    x.addEventListener('click', () => this.close());
    return x;
  }

  private renderStaff(id: StaffId) {
    const head = h('div', 'head', undefined, h('b', '', STAFF_TITLE[id]));
    if (this.mode === 'full') head.append(this.closeButton());
    const kids: Node[] = [head];
    if (id === 'receptionist') kids.push(h('h4', '', 'Plan usage'), ...usageNodes(this.usage, Date.now()));
    else kids.push(h('div', 'state', 'Double-click to open the Claude app.'));
    this.el.replaceChildren(...kids);
  }

  private render() {
    if (this.staff) return this.renderStaff(this.staff);
    const v = this.view;
    if (!v) return;
    const now = Date.now();
    const full = this.mode === 'full';
    const kids: Node[] = [];

    const dot = h('span', 'dot');
    dot.style.background = v.colour;
    const name = v.kind === 'subagent' ? `${v.label} (intern)` : v.label;
    const head = h('div', 'head', undefined, dot, h('b', '', name));
    if (full) head.append(this.closeButton());
    kids.push(head);
    kids.push(h('div', 'state', `${stateLine(v)} · ${ago(now - v.since)}`));
    const task = v.taskSummary || v.title;
    if (task) kids.push(h('div', 'task', task));
    const todo = todoLine(v);
    if (!full && todo) kids.push(h('div', 'todo', todo));

    if (full) {
      const facts: [string, string | undefined][] = [
        ['Folder', v.cwd],
        ['Model', v.model],
        ['Context', v.contextTokens !== undefined ? `${Math.round(v.contextTokens / 1000)}k tokens` : undefined],
        ['Mode', v.permissionMode],
        ['Session', v.sessionId],
        ['Type', v.agentType],
      ];
      const dl = h('dl');
      for (const [k, val] of facts) if (val) dl.append(h('dt', '', k), h('dd', '', val));
      kids.push(dl);

      if (v.todos?.length) {
        const ul = h('ul', 'todos');
        for (const t of v.todos) ul.append(h('li', t.status, t.content));
        kids.push(h('h4', '', todoLine(v)!.split(' · ')[0]), ul);
      }
      if (v.recentTools.length) {
        const ul = h('ul', 'tools');
        for (const c of v.recentTools.slice(-RECENT_TOOLS).reverse()) ul.append(toolRow(c, now));
        kids.push(h('h4', '', 'Recent tools'), ul);
      }
      if (v.kind === 'session') kids.push(h('div', 'hint', 'Double-click the agent to bring its terminal to the front.'));
    }
    this.el.replaceChildren(...kids);
  }
}
