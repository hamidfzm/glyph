import { readdirSync, readFileSync, rmSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

// The processes the smoke suite and the driver launch, found through /proc:
// both run the app on Linux only.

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

/** Whether group `group` still holds the driver (xvfb-run, Xvfb or tauri-driver), and is not a reused pid. */
export function driverRunning(group: number): boolean {
  return members(group).some((pid) =>
    /xvfb-run|Xvfb|tauri-driver/.test(read(`/proc/${pid}/cmdline`)),
  );
}

/** End group `group` if it still holds the driver, with or without its leader. */
export function killGroup(group: number): void {
  if (!driverRunning(group)) return;
  try {
    // The negative pid reaches the whole group: xvfb-run, Xvfb, the bus, the driver and the app.
    process.kill(-group);
  } catch {
    // Already gone.
  }
}

/**
 * Remove profile `dir` once no process runs with it in its environment, waiting
 * up to `timeout` ms: an app that is closing still writes into it.
 */
export async function removeProfile(dir: string, timeout = 10_000): Promise<void> {
  const inUse = () =>
    pids().some((pid) => pid !== process.pid && read(`/proc/${pid}/environ`).includes(dir));
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline && inUse()) await sleep(100);
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
