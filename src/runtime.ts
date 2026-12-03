// Engine + event server + transcript watcher, shared by the headless engine (src/main.ts)
// and the Electron app (src/electron/main.ts).
import { StateEngine } from './core/engine.ts';
import { normalizeHook } from './core/normalize.ts';
import { TranscriptTail } from './core/transcript.ts';
import type { Snapshot } from './core/types.ts';
import { UsageStore } from './core/usage.ts';
import { createEventServer } from './server/server.ts';

const TICK_MS = 250;
const TRANSCRIPT_POLL_MS = 2_000;

export interface RuntimeOptions {
  port: number;
  token?: string;
  debugHtml?: string;
  /** Called with a fresh snapshot whenever anything visible changed. */
  onSnapshot?: (s: Snapshot) => void;
  /** A hook arrived and its process is still connected on `clientPort` (terminal focus lookup). */
  onHookClient?: (sessionId: string, clientPort: number, serverPort: number) => Promise<unknown> | undefined;
}

export interface Runtime {
  start(): Promise<void>;
  stop(): void;
  snapshot(): Snapshot;
  acknowledge(agentId: string): boolean;
}

export function createRuntime(opts: RuntimeOptions): Runtime {
  const engine = new StateEngine();
  const tails = new Map<string, TranscriptTail>();
  const timers: NodeJS.Timeout[] = [];
  const usage = new UsageStore();
  /** Usage changed since the last publish (it isn't part of the engine's own change tracking). */
  let usageDirty = false;
  /** Windows that reset drop out of the card: republish when the next one passes. */
  let usageExpiry = Infinity;
  const snap = (now: number): Snapshot => ({ ...engine.snapshot(now), usage: usage.current(now) });

  const server = createEventServer(
    {
      onHook(payload, client) {
        const now = Date.now();
        const ev = normalizeHook(payload, now);
        if (!ev) return;
        engine.ingest(ev, now);
        publish(now);
        return opts.onHookClient?.(ev.sessionId, client.port, opts.port);
      },
      onAck: (id) => acknowledge(id),
      onStatusLine(payload) {
        const now = Date.now();
        if (!usage.ingest(payload, now)) return;
        usageDirty = true;
        publish(now);
      },
      snapshot: () => snap(Date.now()),
    },
    { token: opts.token, debugHtml: opts.debugHtml },
  );

  function publish(now: number) {
    const changed = engine.tick(now);
    if (now >= usageExpiry) usageDirty = true;
    if (!changed && !usageDirty) return;
    usageDirty = false;
    const s = snap(now);
    usageExpiry = Math.min(Infinity, ...(s.usage?.windows.map((w) => w.resetsAt ?? Infinity) ?? []));
    server.broadcast(s);
    opts.onSnapshot?.(s);
  }

  function acknowledge(id: string) {
    const now = Date.now();
    const ok = engine.acknowledge(id, now);
    publish(now);
    return ok;
  }

  async function pollTranscripts() {
    const wanted = engine.transcripts();
    for (const [sid, tail] of tails) if (wanted.get(sid) !== tail.path) tails.delete(sid);
    for (const [sid, path] of wanted) if (!tails.has(sid)) tails.set(sid, new TranscriptTail(path));
    for (const [sid, tail] of tails) {
      const info = await tail.poll().catch(() => null);
      if (info && (info.grew || info.model || info.title || info.contextTokens !== undefined)) engine.transcript(sid, info, Date.now());
    }
    publish(Date.now());
  }

  return {
    async start() {
      await server.listen(opts.port);
      timers.push(setInterval(() => publish(Date.now()), TICK_MS));
      let polling = false;
      timers.push(
        setInterval(() => {
          if (polling) return;
          polling = true;
          pollTranscripts().finally(() => (polling = false));
        }, TRANSCRIPT_POLL_MS),
      );
    },
    stop() {
      timers.forEach(clearInterval);
      server.close();
    },
    snapshot: () => snap(Date.now()),
    acknowledge,
  };
}

export function portInUseMessage(err: unknown, port: number): string {
  return (err as NodeJS.ErrnoException)?.code === 'EADDRINUSE'
    ? `Port ${port} is busy: is another copy (npm run engine, the widget, or the M0 spike logger) still running?`
    : String(err);
}
