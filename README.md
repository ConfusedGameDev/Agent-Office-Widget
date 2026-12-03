# Agent Office Widget

A small always-on-top Windows desktop widget showing a 3D office diorama where every
[Claude Code](https://claude.com/claude-code) session is a worker at a desk and its sub-agents are interns at cubicles.
Workers animate according to what their session is doing: a raised hand means the terminal needs you,
a little dance means the task is done.

Status: working day to day. The 3D office, Termi workers, details cards, terminal focus, the receptionist's
plan-usage card and the manager (opens the Claude app) are in; polish and an installer are in progress.

## How it works

- Claude Code [hooks](https://code.claude.com/docs/en/hooks) post every event (session start/end, prompts, tool calls,
  permission requests, notifications, sub-agents) to a local server on `127.0.0.1:47800`. They are async command hooks,
  so Claude Code never waits on the widget and nothing is printed when it isn't running.
- `src/core/` is the state engine: one state machine per session and sub-agent (idle, thinking, reading, typing,
  running, delegating, error, raise hand, escalated, dancing, …), plus a transcript watcher for model and context size.
- `src/electron/` + `src/renderer/` are the Electron app and the three.js office.

## Install

Download `AgentOffice-Setup-<version>.exe` (built with `npm run dist`, into `dist/`) and run it: it installs for
your user only (no admin), adds a Start menu entry and starts the app. On first launch it asks to connect to
Claude Code (adds the hooks and status line, backup first). Needs Windows 10/11 and Claude Code.
The installer isn't code-signed yet, so Windows SmartScreen asks once: *More info → Run anyway*.

## Run from source

Requires Node 24+ on Windows.

```sh
npm install
node tools/hooks.ts install     # hooks + usage status line in ~/.claude/settings.json (backup first; also in the tray)
npm start                      # the widget; Ctrl+Alt+O shows/hides it, Ctrl+Alt+P moves it to the next corner (then on to the next monitor)
```

Other commands:

| Command | What it does |
| --- | --- |
| `npm run dev` | Widget with hot reload |
| `npm run engine` | Headless state engine; debug page at http://127.0.0.1:47800/ |
| `npm test` / `npm run typecheck` | Unit tests / type check |
| `node tools/demo.ts [port]` | Post a fake office scene |
| `node tools/replay.ts <log.jsonl>` | Replay a hook log through the engine |
| `node tools/hooks.ts uninstall` / `status` | Remove the hooks and status line again / show what's installed |

Hook payloads include tool inputs (file contents, commands). They are kept in memory only and never leave the machine.
