# Agent Office Widget

A small always-on-top Windows desktop widget showing a 3D office diorama where every
[Claude Code](https://claude.com/claude-code) session is a worker at a desk and its sub-agents are interns at cubicles.
Workers animate according to what their session is doing: a raised hand means the terminal needs you,
a little dance means the task is done.

Status: early development. The state engine and the widget shell (grey-box office, capsule workers) work;
3D models and animations come next.

## How it works

- Claude Code [hooks](https://code.claude.com/docs/en/hooks) post every event (session start/end, prompts, tool calls,
  permission requests, notifications, sub-agents) to a local server on `127.0.0.1:47800`. They are async command hooks,
  so Claude Code never waits on the widget and nothing is printed when it isn't running.
- `src/core/` is the state engine: one state machine per session and sub-agent (idle, thinking, reading, typing,
  running, delegating, error, raise hand, escalated, dancing, …), plus a transcript watcher for model and context size.
- `src/electron/` + `src/renderer/` are the Electron app and the three.js office.

## Run

Requires Node 24+ on Windows.

```sh
npm install
node spike/hooks.mjs install   # adds the hooks to ~/.claude/settings.json (backup made first)
npm start                      # the widget; Ctrl+Alt+O shows/hides it
```

Other commands:

| Command | What it does |
| --- | --- |
| `npm run dev` | Widget with hot reload |
| `npm run engine` | Headless state engine; debug page at http://127.0.0.1:47800/ |
| `npm test` / `npm run typecheck` | Unit tests / type check |
| `node tools/demo.ts [port]` | Post a fake office scene |
| `node tools/replay.ts <log.jsonl>` | Replay a hook log through the engine |
| `node spike/hooks.mjs uninstall` | Remove the hooks again |

Hook payloads include tool inputs (file contents, commands). They are kept in memory only and never leave the machine.
