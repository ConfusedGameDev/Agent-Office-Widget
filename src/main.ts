// Headless engine with the debug page, no window: npm run engine, then open http://127.0.0.1:47800/
// Env: AGENT_OFFICE_PORT (default 47800), AGENT_OFFICE_TOKEN (optional; require X-Agent-Office-Token).
import { createRuntime, portInUseMessage } from './runtime.ts';

const port = Number(process.env.AGENT_OFFICE_PORT ?? 47800);
const runtime = createRuntime({ port, token: process.env.AGENT_OFFICE_TOKEN });

try {
  await runtime.start();
} catch (err) {
  console.error(portInUseMessage(err, port));
  process.exit(1);
}
console.log(`Agent Office state engine on http://127.0.0.1:${port}/ (hooks POST /hook)`);

process.on('SIGINT', () => {
  runtime.stop();
  process.exit(0);
});
