// Kills the page process of a running `glyph export` and requires the export to
// end with an error. Only the page reports how an export went, so an app that
// misses its death waits forever.
//
// Usage: node scripts/check-export-page-death.mjs <glyph binary>
//
// For CI: on macOS it ends every web page process that starts meanwhile, a
// browser's too.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const LIMIT_MS = 60_000;
// Past the start: WebKit ends the app itself, with an error of its own, when a
// page process dies while it starts.
const STARTED_MS = 2_000;
// Some 20 s of work on a fast machine, so the export is still busy when its page
// is killed, however long listing the processes takes.
const NOTES = 500;
const PARAGRAPHS = 400;

/** Every process as [pid, parent pid, command line]. */
function processes() {
  if (process.platform === "win32") {
    const query =
      "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.ParentProcessId) $($_.CommandLine)\" }";
    const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", query], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    return parse(out);
  }
  return parse(execFileSync("ps", ["-axww", "-o", "pid=,ppid=,args="], { encoding: "utf8" }));
}

const parse = (out) =>
  out
    .split(/\r?\n/)
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s*(.*)$/))
    .filter(Boolean)
    .map(([, pid, parent, command]) => [Number(pid), Number(parent), command]);

const PAGE = {
  linux: /WebKitWebProcess/,
  win32: /msedgewebview2\.exe.*--type=renderer/,
  darwin: /com\.apple\.WebKit\.WebContent/,
}[process.platform];

/** The export's page processes. */
function pagesOf(root, before) {
  const all = processes();
  const pages = all.filter(([, , command]) => PAGE.test(command)).map(([pid]) => pid);
  // launchd starts them on macOS, so there only being new tells whose they are.
  if (process.platform === "darwin") return pages.filter((pid) => !before.has(pid));
  const parents = new Map(all.map(([pid, parent]) => [pid, parent]));
  const isOurs = (pid) => {
    const seen = new Set();
    for (let at = pid; at && !seen.has(at); at = parents.get(at)) {
      if (at === root) return true;
      seen.add(at);
    }
    return false;
  };
  return pages.filter(isOurs);
}

const [binary] = process.argv.slice(2);
if (!binary) {
  console.error("usage: node scripts/check-export-page-death.mjs <glyph binary>");
  process.exit(2);
}
const dir = mkdtempSync(path.join(tmpdir(), "glyph-page-death-"));
const notes = path.join(dir, "notes");
mkdirSync(notes);
const text = "Some *text* with a [[note 1]] and `code`.\n\n".repeat(PARAGRAPHS);
for (let i = 0; i < NOTES; i++) writeFileSync(path.join(notes, `note ${i}.md`), text);
const before = new Set(processes().map(([pid]) => pid));
const child = spawn(binary, ["export", notes, "--format", "site", "--out", path.join(dir, "site")], {
  stdio: ["ignore", "ignore", "pipe"],
  windowsHide: true,
});
let stderr = "";
child.stderr.setEncoding("utf8").on("data", (text) => {
  stderr += text;
});
const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));

let killed = 0;
const isRunning = () => child.exitCode === null && child.signalCode === null;
const deadline = Date.now() + LIMIT_MS;
// Until the export ends, not until the first kill: on macOS that one may have been a stranger's.
while (isRunning() && Date.now() < deadline) {
  const pages = pagesOf(child.pid, before);
  if (pages.length > 0) await sleep(STARTED_MS);
  for (const pid of pages) {
    try {
      process.kill(pid, "SIGKILL");
      killed++;
    } catch {
      // It ended by itself in the meantime.
    }
  }
  await sleep(100);
}
const hung = isRunning();
if (hung) child.kill("SIGKILL");
const { code, signal } = await ended;

const problem =
  (hung && `the export was still running after ${LIMIT_MS / 1000} s`) ||
  (!killed && "the export ended before its page process was killed") ||
  (code !== 1 && `the export ended with ${code ?? signal}, not 1`) ||
  (!stderr.includes("Export failed: the web page process ended unexpectedly") &&
    "stderr does not say the page process ended");
console.log(stderr.trim());
if (problem) {
  console.error(`FAIL: ${problem} (page processes killed: ${killed})`);
  process.exitCode = 1;
} else {
  console.log(`ok: the export ended with 1 (page processes killed: ${killed})`);
}
try {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
} catch (error) {
  // Says nothing about the export.
  console.warn(`could not remove ${dir}: ${error.message}`);
}
