// Engine + event server + transcript watcher, shared by the headless engine (src/main.ts)
// and the Electron app (src/electron/main.ts).
import { StateEngine } from './core/engine.ts';
import { normalizeHook } from './core/normalize.ts';
import { TranscriptTail } from './core/transcript.ts';
import type { Snapshot } from './core/types.ts';
import { createEventServer } from './server/server.ts';

const TICK_MS = 250;
const TRANSCRIPT_POLL_MS = 2_000;

export interface RuntimeOptions {
  port: number;
  token?: string;
  debugHtml?: string;
  /** Called with a fresh snapshot whenever anything visible changed. */
  onSnapshot?: (s: Snapshot) => void;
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

  const server = createEventServer(
    {
      onHook(payload) {
        const now = Date.now();
        const ev = normalizeHook(payload, now);
        if (!ev) return;
        engine.ingest(ev, now);
        publish(now);
      },
      onAck: (id) => acknowledge(id),
      snapshot: () => engine.snapshot(Date.now()),
    },
    { token: opts.token, debugHtml: opts.debugHtml },
  );

  function publish(now: number) {
    if (!engine.tick(now)) return;
    const s = engine.snapshot(now);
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
    snapshot: () => engine.snapshot(Date.now()),
    acknowledge,
  };
}

export function portInUseMessage(err: unknown, port: number): string {
  return (err as NodeJS.ErrnoException)?.code === 'EADDRINUSE'
    ? `Port ${port} is busy: is another copy (npm run engine, the widget, or the M0 spike logger) still running?`
    : String(err);
}
