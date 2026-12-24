// Kills the page process of a running `glyph export` and requires the export to
// end with an error. Only the page reports how an export went, so an app that
// misses its death waits forever.
//
// Usage: node scripts/check-export-page-death.mjs <glyph binary> <folder to export>
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const LIMIT_MS = 60_000;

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

const [binary, input] = process.argv.slice(2);
if (!binary || !input) {
  console.error("usage: node scripts/check-export-page-death.mjs <glyph binary> <folder to export>");
  process.exit(2);
}
const out = mkdtempSync(path.join(tmpdir(), "glyph-page-death-"));
const before = new Set(processes().map(([pid]) => pid));
const child = spawn(binary, ["export", input, "--format", "site", "--out", path.join(out, "site")], {
  stdio: ["ignore", "ignore", "pipe"],
  windowsHide: true,
});
let stderr = "";
child.stderr.setEncoding("utf8").on("data", (text) => {
  stderr += text;
});
const ended = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));

let killed = 0;
const deadline = Date.now() + LIMIT_MS;
while (!killed && child.exitCode === null && Date.now() < deadline) {
  const pages = pagesOf(child.pid, before);
  // WebKit ends the app itself, with an error of its own, when a page process
  // dies while it starts.
  if (pages.length > 0) await sleep(500);
  for (const pid of pages) {
    try {
      process.kill(pid, "SIGKILL");
      killed++;
    } catch {
      // It ended by itself in the meantime.
    }
  }
  if (!killed) await sleep(50);
}

// Unreferenced, or the timer would keep this script running after the export ended.
const result = await Promise.race([ended, sleep(LIMIT_MS, null, { ref: false })]);
if (!result) child.kill("SIGKILL");
await ended;
rmSync(out, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

const problem =
  (!killed && "the export ended before its page process was found") ||
  (!result && `the export was still waiting ${LIMIT_MS / 1000} s after its page process ended`) ||
  (result.code !== 1 && `the export ended with ${result.code ?? result.signal}, not 1`) ||
  (!/Export failed: .*process/.test(stderr) && "stderr does not say the page process ended");
console.log(stderr.trim());
if (problem) {
  console.error(`FAIL: ${problem}`);
  process.exit(1);
}
console.log(`ok: ${killed} page process killed, the export ended with 1`);
