// Event server (PRD §5.1, §10). Binds to 127.0.0.1 only.
//   POST /hook      hook payloads (answered 204; hooks are async, so a short hold for the
//                   terminal lookup never holds up Claude Code)
//   GET  /          debug page
//   GET  /state     current snapshot as JSON
//   GET  /stream    snapshots as server-sent events
//   POST /ack/:id   acknowledge an agent (stop its dance)
//   POST /statusline  status line input (plan usage, PRD §5.7); answered 204 with no body, so the
//                   status line command prints nothing
import http from 'node:http';
import fs from 'node:fs';
import type { Snapshot } from '../core/types.ts';

const MAX_BODY = 32 * 1024 * 1024; // Write/Edit hooks carry whole files
/** Longest we keep a hook's connection open for onHook's promise (curl gives up at 2 s). */
const MAX_HOLD_MS = 1700;

export interface ServerHandlers {
  /** May return a promise: the 204 waits for it (capped), keeping the hook's process alive meanwhile. */
  onHook(payload: unknown, client: { port: number }): void | Promise<unknown>;
  onAck(agentId: string): boolean;
  onStatusLine?(payload: unknown): void;
  snapshot(): Snapshot;
}

export interface EventServer {
  listen(port: number): Promise<void>;
  broadcast(s: Snapshot): void;
  close(): void;
}

/** `debugHtml`: pass the page in when bundled (Electron imports it with `?raw`); otherwise it's read from disk. */
export function createEventServer(h: ServerHandlers, opts: { token?: string; debugHtml?: string } = {}): EventServer {
  const debugHtml = opts.debugHtml ?? fs.readFileSync(new URL('./debug.html', import.meta.url), 'utf8');
  const streams = new Set<http.ServerResponse>();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'POST' && url.pathname === '/statusline') {
      const chunks: Buffer[] = [];
      let size = 0;
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size <= 1024 * 1024) chunks.push(c);
      });
      req.on('end', () => {
        res.writeHead(204).end();
        if (size > 1024 * 1024) return;
        try {
          h.onStatusLine?.(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (err) {
          console.warn('bad status line payload:', (err as Error).message);
        }
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/hook') {
      if (opts.token && req.headers['x-agent-office-token'] !== opts.token) {
        res.writeHead(401).end();
        req.resume();
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size <= MAX_BODY) chunks.push(c);
      });
      req.on('end', () => {
        const done = () => res.writeHead(204).end();
        if (size > MAX_BODY) return done();
        let hold: void | Promise<unknown> = undefined;
        try {
          hold = h.onHook(JSON.parse(Buffer.concat(chunks).toString('utf8')), { port: req.socket.remotePort ?? 0 });
        } catch (err) {
          console.warn('bad hook payload:', (err as Error).message);
        }
        if (!hold) return done();
        const cap = setTimeout(done, MAX_HOLD_MS);
        hold.finally(() => {
          clearTimeout(cap);
          if (!res.headersSent) done();
        });
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(debugHtml);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(h.snapshot()));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(h.snapshot())}\n\n`);
      streams.add(res);
      req.on('close', () => streams.delete(res));
      return;
    }

    const ack = url.pathname.match(/^\/ack\/(.+)$/);
    if (req.method === 'POST' && ack) {
      res.writeHead(h.onAck(decodeURIComponent(ack[1])) ? 204 : 404).end();
      return;
    }

    res.writeHead(404).end();
  });

  return {
    listen: (port) =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => resolve());
      }),
    broadcast: (s) => {
      const msg = `data: ${JSON.stringify(s)}\n\n`;
      for (const res of streams) res.write(msg);
    },
    close: () => {
      for (const res of streams) res.end();
      server.close();
    },
  };
}
