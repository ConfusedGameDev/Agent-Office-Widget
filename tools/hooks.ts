// Install, repair or remove the widget's hooks and status line in ~/.claude/settings.json from the
// command line (the tray does the same). Usage: node tools/hooks.ts install | uninstall | status
// Port: AGENT_OFFICE_PORT (default 47800). A backup is written before any change.
import { HOOK_EVENTS } from '../src/core/hookConfig.ts';
import { hookStatusFile, installHooksFile, uninstallHooksFile } from '../src/hooksFile.ts';

const port = Number(process.env.AGENT_OFFICE_PORT ?? 47800);
const cmd = process.argv[2];

if (cmd === 'install' || cmd === 'uninstall') {
  const r = cmd === 'install' ? installHooksFile(port) : uninstallHooksFile(port);
  if (r.backup) console.log(`backup: ${r.backup}`);
  console.log(r.summary);
} else if (cmd === 'status') {
  const s = hookStatusFile(port);
  console.log(`hooks on ${s.events.length}/${HOOK_EVENTS.length} events${s.missing.length ? ` (missing: ${s.missing.join(', ')})` : ''}`);
  console.log(`status line: ${s.statusLine}`);
} else {
  console.log('usage: node tools/hooks.ts install | uninstall | status');
  process.exit(1);
}
