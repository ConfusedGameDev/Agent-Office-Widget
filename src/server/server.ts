// Event server (PRD §5.1, §10). Binds to 127.0.0.1 only.
//   POST /hook      hook payloads (answered 204 at once, never holds up Claude Code)
//   GET  /          debug page
//   GET  /state     current snapshot as JSON
//   GET  /stream    snapshots as server-sent events
//   POST /ack/:id   acknowledge an agent (stop its dance)
import http from 'node:http';
import fs from 'node:fs';
import type { Snapshot } from '../core/types.ts';

const MAX_BODY = 32 * 1024 * 1024; // Write/Edit hooks carry whole files

export interface ServerHandlers {
  onHook(payload: unknown): void;
  onAck(agentId: string): boolean;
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
        res.writeHead(204).end();
        if (size > MAX_BODY) return;
        try {
          h.onHook(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (err) {
          console.warn('bad hook payload:', (err as Error).message);
        }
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
