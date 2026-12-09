import { readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isAppProfile } from "./appProfile.ts";

// The processes the smoke suite and the driver launch, found through /proc, so
// on Linux only: elsewhere none is found, and a profile is removed at once.

function pids(): number[] {
  try {
    return readdirSync("/proc")
      .filter((entry) => /^\d+$/.test(entry))
      .map(Number);
  } catch {
    return [];
  }
}

function read(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** The processes in group `group`, which can outlive its leader. */
function members(group: number): number[] {
  return pids().filter((pid) => {
    const stat = read(`/proc/${pid}/stat`);
    // After the command name in parentheses come the state, the parent and the group.
    const [state, , pgrp] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return state !== "Z" && Number(pgrp) === group;
  });
}

/** Whether process `pid` has `dir`, or a path inside it, in its environment. */
function runsWith(pid: number, dir: string): boolean {
  return read(`/proc/${pid}/environ`)
    .split("\0")
    .some((entry) => {
      const value = entry.slice(entry.indexOf("=") + 1);
      return value === dir || value.startsWith(`${dir}/`);
    });
}

// What `start` launches into the group; xvfb-run is a script, so its name is the second argument.
const LAUNCHED = new Set(["xvfb-run", "Xvfb", "tauri-driver", "WebKitWebDriver", "glyph"]);

/**
 * Whether group `group` still holds something the driver launched with profile
 * `profile`, which every launch carries: a reused pid, even the user's own
 * Glyph, does not.
 */
export function driverRunning(group: number, profile: string | undefined): boolean {
  if (!profile) return false;
  return members(group).some(
    (pid) =>
      runsWith(pid, profile) &&
      read(`/proc/${pid}/cmdline`)
        .split("\0")
        .slice(0, 2)
        .some((arg) => LAUNCHED.has(path.basename(arg))),
  );
}

/**
 * End group `group` if it still holds the driver launched with `profile`, with
 * or without its leader: a terminate signal, then a kill for whatever is left
 * after `grace` ms.
 */
export async function killGroup(
  group: number,
  profile: string | undefined,
  grace = 3_000,
): Promise<void> {
  const signal = (name: NodeJS.Signals) => {
    try {
      // The negative pid reaches the whole group: xvfb-run, Xvfb, the bus, the driver and the app.
      process.kill(-group, name);
    } catch {
      // Already gone.
    }
  };
  if (!driverRunning(group, profile)) return;
  signal("SIGTERM");
  const deadline = Date.now() + grace;
  while (Date.now() < deadline && members(group).length > 0) await sleep(100);
  if (members(group).length > 0) signal("SIGKILL");
}

/**
 * Remove profile `dir` once no process runs with it in its environment: an app
 * that is closing still writes into it. What still runs with it after `timeout`
 * ms is ended first; only this suite's launches carry the throwaway path, and
 * one left running would hold the test runner's output open. Anything but a
 * profile the harness made is refused, so no other folder or process is touched.
 */
export async function removeProfile(dir: string, timeout = 10_000): Promise<void> {
  if (!isAppProfile(dir) || !path.isAbsolute(dir)) {
    throw new Error(`Refusing to remove ${dir}: not a profile the harness made.`);
  }
  const holders = () => pids().filter((pid) => pid !== process.pid && runsWith(pid, dir));
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline && holders().length > 0) await sleep(100);
  const left = holders();
  if (left.length > 0) {
    console.error(`Ending process ${left.join(", ")}, still running with ${dir}.`);
    for (const pid of left) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Already gone.
      }
    }
    const killed = Date.now() + 2_000;
    while (Date.now() < killed && holders().length > 0) await sleep(50);
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
