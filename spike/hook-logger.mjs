// M0 spike: receive Claude Code HTTP hook payloads and append them to spike/logs/hooks-<date>.jsonl.
// Run: node spike/hook-logger.mjs   (Ctrl+C to stop)
// Logs contain tool inputs (file contents, commands): they are gitignored, keep them local.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.AGENT_OFFICE_PORT ?? 47800);
const here = path.dirname(fileURLToPath(import.meta.url));
const logDir = path.join(here, 'logs');
fs.mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, `hooks-${new Date().toISOString().slice(0, 10)}.jsonl`);

const server = http.createServer((req, res) => {
  if (req.method !== 'POST' || !req.url.startsWith('/hook')) {
    res.writeHead(404).end();
    return;
  }
  const t0 = performance.now();
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    // Answer first with an empty 2xx (= success, no decision) so Claude Code is never held up.
    res.writeHead(204).end();
    let payload;
    try { payload = JSON.parse(body); } catch { payload = { _unparsed: body }; }
    const record = { _received: new Date().toISOString(), _headers: req.headers, ...payload };
    fs.appendFile(logFile, JSON.stringify(record) + '\n', () => {});
    const p = payload ?? {};
    const who = `${String(p.session_id ?? '?').slice(0, 8)}${p.agent_id ? '/' + String(p.agent_id).slice(0, 8) : ''}`;
    const what = p.tool_name ?? p.notification_type ?? p.source ?? p.reason ?? '';
    console.log(`${new Date().toLocaleTimeString()} ${who.padEnd(17)} ${String(p.hook_event_name).padEnd(20)} ${what}  (${(performance.now() - t0).toFixed(1)}ms)`);
  });
});

server.listen(PORT, '127.0.0.1', () => console.log(`hook logger on http://127.0.0.1:${PORT}/hook -> ${logFile}`));
