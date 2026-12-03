// Terminal focus (PRD §3, §5.6): double-clicking an agent brings its terminal window to the front.
//
// Hook payloads carry no process id, so we find it ourselves while a hook's curl is still connected:
// netstat maps the connection's port to curl's PID, and a process snapshot walks up from curl to the
// Claude Code process (curl → shell(s) → claude.exe). On double-click we walk up from claude.exe to the
// window that shows its console (falling back to the first ancestor that owns a window) and bring it to the front.
//
// No native modules: a small PowerShell helper compiles the Win32 calls once (~1 s), answers over
// stdin/stdout in milliseconds, and exits after 30 s idle so it holds no memory between uses.
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { log } from './log.ts';

const IDLE_EXIT_MS = 30_000;
const CLAUDE = /^(claude|node)(\.exe)?$/i;

const HELPER = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Collections.Generic; using System.Text;
public static class Office {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct PE { public uint dwSize, cntUsage, th32ProcessID; public IntPtr th32DefaultHeapID; public uint th32ModuleID, cntThreads, th32ParentProcessID; public int pcPriClassBase; public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile; }
  [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint f, uint p);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr h, ref PE e);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr h, ref PE e);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr w);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr w, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

  static IntPtr Window(uint id) {
    try { return Process.GetProcessById((int)id).MainWindowHandle; } catch { return IntPtr.Zero; }
  }

  // Ancestors of id, nearest first: "pid name window" per line, window 1 when it owns a main window.
  public static string Up(uint id) {
    var par = new Dictionary<uint, uint>(); var name = new Dictionary<uint, string>();
    IntPtr h = CreateToolhelp32Snapshot(2, 0); var e = new PE(); e.dwSize = (uint)Marshal.SizeOf(typeof(PE));
    for (bool ok = Process32FirstW(h, ref e); ok; ok = Process32NextW(h, ref e)) { par[e.th32ProcessID] = e.th32ParentProcessID; name[e.th32ProcessID] = e.szExeFile; }
    CloseHandle(h);
    var sb = new StringBuilder();
    for (int i = 0; i < 16 && id != 0 && name.ContainsKey(id); i++) {
      sb.Append(id).Append(' ').Append(name[id].Replace(' ', '_')).Append(' ').Append(Window(id) != IntPtr.Zero ? 1 : 0).Append('|');
      id = par[id];
    }
    return sb.ToString();
  }

  [DllImport("kernel32.dll")] static extern bool FreeConsole();
  [DllImport("kernel32.dll")] static extern bool AttachConsole(uint pid);
  [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern uint GetConsoleTitleW(StringBuilder s, uint n);
  /** The console title read by the last ConsoleOwner call (Claude Code sets it; Windows Terminal shows it as the tab name). */
  public static string LastTitle = "";
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr w, uint flags);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);

  // The window that shows a console process. One WindowsTerminal.exe hosts all of its windows, so its
  // "main window" is just one of them; instead, borrow the process's console for a moment: in Windows
  // Terminal that console's window is owned by the exact terminal window hosting the session (and
  // under classic conhost it is that window). Our own stdio is pipes, so dropping our console is safe.
  public static IntPtr ConsoleOwner(uint pid) {
    FreeConsole();
    LastTitle = "";
    if (!AttachConsole(pid)) return IntPtr.Zero;
    IntPtr c = GetConsoleWindow();
    var sb = new StringBuilder(1024);
    GetConsoleTitleW(sb, 1024);
    LastTitle = sb.ToString();
    FreeConsole();
    if (c == IntPtr.Zero) return IntPtr.Zero;
    IntPtr w = GetAncestor(c, 3); // GA_ROOTOWNER
    return w != IntPtr.Zero && IsWindowVisible(w) ? w : IntPtr.Zero;
  }

  public static bool Focus(uint id) {
    return FocusWindow(Window(id));
  }

  public static bool FocusWindow(IntPtr w) {
    if (w == IntPtr.Zero) return false;
    if (IsIconic(w)) ShowWindowAsync(w, 9); // SW_RESTORE
    // Windows only lets the foreground process change the foreground window; a synthetic Alt press
    // lifts that lock for us (the widget the user just double-clicked is not this helper).
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    return SetForegroundWindow(w);
  }
}
'@
# Windows Terminal: select the tab whose name is the session's console title. Claude Code's title starts
# with a spinner glyph that changes while it works, so compare without leading symbols as a fallback.
function Select-Tab([IntPtr]$Window, [string]$Title) {
  if (-not $Title) { return 'no-title' }
  $root = [Windows.Automation.AutomationElement]::FromHandle($Window)
  $cond = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::TabItem)
  $tabs = @($root.FindAll([Windows.Automation.TreeScope]::Descendants, $cond))
  if ($tabs.Count -eq 0) { return 'no-tabs' }
  $bare = { param($s) ($s -replace '^[^\p{L}\p{N}]+', '').Trim() }
  $tab = $tabs | Where-Object { $_.Current.Name -eq $Title } | Select-Object -First 1
  if (-not $tab) { $want = & $bare $Title; $tab = $tabs | Where-Object { (& $bare $_.Current.Name) -eq $want } | Select-Object -First 1 }
  if (-not $tab) { return 'tab-not-found' }
  $tab.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select()
  return 'tab'
}

# session <claude pid> <fallback pid>: the session's own console window (and its tab), else the
# fallback ancestor's main window. Answers "console <tab result>", "window", "none" or "refused".
function Focus-Session([uint32]$Claude, [uint32]$Fallback) {
  $w = [Office]::ConsoleOwner($Claude)
  if ($w -ne [IntPtr]::Zero) {
    $tab = try { Select-Tab $w ([Office]::LastTitle) } catch { 'tab-error' }
    if ([Office]::FocusWindow($w)) { return "console $tab" } else { return 'refused' }
  }
  if ($Fallback -and [Office]::Focus($Fallback)) { return 'window' }
  return 'none'
}

[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $p = $line.Split(' ')
  try {
    if ($p[0] -eq 'up') { [Console]::Out.WriteLine([Office]::Up([uint32]$p[1])) }
    elseif ($p[0] -eq 'focus') { [Console]::Out.WriteLine([Office]::Focus([uint32]$p[1])) }
    elseif ($p[0] -eq 'app') {
      # The Claude desktop app: a claude.exe under AnthropicClaude (Claude Code's CLI is also claude.exe)
      # with a visible main window. Hidden to the tray = no main window = 'none' (the caller launches it).
      $app = Get-Process claude -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -like '*\AnthropicClaude\*' } | Select-Object -First 1
      if ($app) { [Console]::Out.WriteLine('focus ' + [Office]::FocusWindow($app.MainWindowHandle)) } else { [Console]::Out.WriteLine('none') }
    }
    elseif ($p[0] -eq 'session') { [Console]::Out.WriteLine((Focus-Session ([uint32]$p[1]) ([uint32]$p[2]))) }
    else { [Console]::Out.WriteLine('?') }
  } catch { [Console]::Out.WriteLine('error ' + $_.Exception.Message) }
}
`;

interface Ancestor {
  pid: number;
  name: string;
  window: boolean;
}

/** One request at a time over the helper's stdin; answers come back one line each. */
class Helper {
  private proc: ChildProcessWithoutNullStreams | undefined;
  private ready: Promise<void> | undefined;
  private queue: ((line: string) => void)[] = [];
  private buf = '';
  private idle: ReturnType<typeof setTimeout> | undefined;

  private start() {
    const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(HELPER, 'utf16le').toString('base64')], { windowsHide: true });
    this.proc = proc;
    this.ready = new Promise((resolve, reject) => {
      this.queue.push(() => resolve()); // the 'ready' line
      proc.once('error', reject);
      proc.once('exit', (code) => reject(new Error(`helper exited (${code})`)));
    });
    proc.stdin.on('error', () => {}); // a write after exit: the exit handler already answered
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d: string) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        this.queue.shift()?.(line);
      }
    });
    proc.stderr.on('data', (d: Buffer) => log('[terminal] helper:', d.toString().trim().slice(0, 300)));
    proc.once('exit', () => {
      if (this.proc === proc) this.proc = this.ready = undefined;
      for (const cb of this.queue.splice(0)) cb('error helper exited');
    });
  }

  async ask(cmd: string): Promise<string> {
    if (!this.proc) this.start();
    clearTimeout(this.idle);
    await this.ready;
    const answer = new Promise<string>((resolve) => this.queue.push(resolve));
    this.proc!.stdin.write(cmd + '\n');
    const line = await answer;
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), IDLE_EXIT_MS);
    return line;
  }

  stop() {
    clearTimeout(this.idle);
    this.proc?.stdin.end();
    this.proc?.kill();
    this.proc = this.ready = undefined;
  }
}

const helper = new Helper();

async function ancestors(pid: number): Promise<Ancestor[]> {
  const line = await helper.ask(`up ${pid}`);
  if (line.startsWith('error')) throw new Error(line);
  return line
    .split('|')
    .filter(Boolean)
    .map((s) => {
      const [p, name, w] = s.split(' ');
      return { pid: Number(p), name, window: w === '1' };
    });
}

/** PID of the process on the other end of a local TCP connection (our server on `serverPort`). */
function pidForPort(clientPort: number, serverPort: number): Promise<number | undefined> {
  return new Promise((resolve) => {
    execFile('netstat.exe', ['-ano', '-p', 'TCP'], { windowsHide: true, timeout: 1500 }, (err, out) => {
      if (err) return resolve(undefined);
      for (const l of out.split('\n')) {
        const [, local, remote, , pid] = l.trim().split(/\s+/);
        if (local === `127.0.0.1:${clientPort}` && remote === `127.0.0.1:${serverPort}`) return resolve(Number(pid));
      }
      resolve(undefined);
    });
  });
}

/** Sessions we've identified, and lookups in flight (one per session). */
const claudePids = new Map<string, number>();
const pending = new Map<string, Promise<unknown>>();
const failures = new Map<string, number>();
const MAX_TRIES = 3;

/**
 * Called for each hook while its curl is still connected. Resolves once the lookup is done (the
 * server holds the response until then, so curl stays alive); no-op for known sessions.
 */
export function identifyHookClient(sessionId: string, clientPort: number, serverPort: number): Promise<unknown> | undefined {
  if (process.platform !== 'win32' || claudePids.has(sessionId) || pending.has(sessionId)) return undefined;
  if ((failures.get(sessionId) ?? 0) >= MAX_TRIES) return undefined;
  const t0 = Date.now();
  const job = (async () => {
    const curl = await pidForPort(clientPort, serverPort);
    if (!curl) throw new Error('no connection found');
    const chain = await ancestors(curl);
    const claude = chain.find((a) => CLAUDE.test(a.name));
    if (!claude) throw new Error(`no Claude process above ${chain.map((a) => a.name).join(' > ')}`);
    claudePids.set(sessionId, claude.pid);
    log('[terminal]', sessionId.slice(0, 8), '→', claude.name, claude.pid, `(${Date.now() - t0} ms)`);
  })()
    .catch((err) => {
      failures.set(sessionId, (failures.get(sessionId) ?? 0) + 1);
      log('[terminal] lookup failed for', sessionId.slice(0, 8), String(err instanceof Error ? err.message : err));
    })
    .finally(() => pending.delete(sessionId));
  pending.set(sessionId, job);
  return job;
}

/** Bring the session's terminal window to the front. False (and logged) when we can't. */
export async function focusTerminal(sessionId: string): Promise<boolean> {
  const pid = claudePids.get(sessionId);
  if (!pid) {
    log('[terminal] focus: no process known for', sessionId.slice(0, 8));
    return false;
  }
  try {
    const chain = await ancestors(pid);
    if (!chain.length || !CLAUDE.test(chain[0].name)) {
      claudePids.delete(sessionId); // the session ended (or the PID was reused)
      log('[terminal] focus: process', pid, 'is gone');
      return false;
    }
    // The session's own console window first; the first windowed ancestor only as a fallback (it is
    // wrong when one terminal process hosts several windows, as Windows Terminal does).
    const owner = chain.find((a) => a.window);
    const how = await helper.ask(`session ${pid} ${owner?.pid ?? 0}`);
    const ok = how.startsWith('console') || how === 'window';
    log('[terminal] focus', sessionId.slice(0, 8), '→', how === 'window' ? `${owner?.name} ${owner?.pid} (fallback)` : how);
    return ok;
  } catch (err) {
    log('[terminal] focus failed:', String(err instanceof Error ? err.message : err));
    return false;
  }
}

/** Start-menu AppID of the Claude desktop app (Squirrel install). */
const CLAUDE_APP_ID = 'com.squirrel.AnthropicClaude.claude';

/**
 * The manager's double-click (PRD §3): bring the Claude desktop app to the front, or start it.
 * Starting it while it sits hidden in the tray makes the running copy show its window (single instance).
 */
export async function focusClaudeApp(): Promise<boolean> {
  try {
    const how = process.platform === 'win32' ? await helper.ask('app') : 'none';
    if (how === 'focus True') {
      log('[claude-app] focused');
      return true;
    }
    log('[claude-app]', how === 'none' ? 'no window: launching' : `focus failed (${how}): launching`);
    execFile('explorer.exe', ['shell:AppsFolder\\' + CLAUDE_APP_ID], () => {}); // explorer exits 1 even on success
    return true;
  } catch (err) {
    log('[claude-app] failed:', String(err instanceof Error ? err.message : err));
    return false;
  }
}

/** Start the helper ahead of the first hook (its ~1-2 s start-up would outlast a hook's connection). */
export function warmTerminalHelper() {
  if (process.platform === 'win32') helper.ask('ping').catch((err) => log('[terminal] helper failed to start:', String(err)));
}

export function stopTerminalHelper() {
  helper.stop();
}
