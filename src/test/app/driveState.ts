import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * What `start` recorded: the checkout it ran from and its own id, the driver's
 * process group and profile once launched, and the session once open.
 */
export type State = {
  root?: string;
  start?: string;
  driver?: number;
  profile?: string;
  session?: string;
};

/**
 * A folder only this user can write, for the state and log files: a private one
 * in the temp folder, whose shared top level anyone could plant a file or link
 * in. Not the session's runtime dir: the app creates a missing one, which would
 * move the state between one command and the next.
 */
export function runDir(tmp = os.tmpdir()): string {
  const uid = process.getuid?.();
  const dir = path.join(tmp, `glyph-drive-${uid}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const entry = lstatSync(dir);
  if (!entry.isDirectory() || entry.uid !== uid || (entry.mode & 0o077) !== 0) {
    throw new Error(`${dir} is not a folder only you can write; remove it.`);
  }
  return dir;
}

/**
 * The state file's text; an empty or unparseable file, which an interrupted
 * start can leave, is an empty state, so `stop` can still clear it.
 */
export function parseState(text: string): State {
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(text);
  } catch {
    return {};
  }
  if (typeof value !== "object" || value === null) return {};
  return {
    root: typeof value.root === "string" ? value.root : undefined,
    start: typeof value.start === "string" ? value.start : undefined,
    // A group id above 1: stop signals `-driver`, so 1 would reach every process the user owns, 0 the caller's
    // own group, and a negative one a single process such as init.
    driver:
      Number.isInteger(value.driver) && (value.driver as number) > 1
        ? (value.driver as number)
        : undefined,
    profile: typeof value.profile === "string" ? value.profile : undefined,
    session: typeof value.session === "string" ? value.session : undefined,
  };
}

/**
 * Remove the state file only while it is still start `start`'s: a stop and a
 * newer start may have come since this one failed.
 */
export function clearOwnState(file: string, start: string): void {
  const now = existsSync(file) ? parseState(readFileSync(file, "utf8")) : {};
  if (now.start === start) rmSync(file, { force: true });
}

/**
 * Why `stop` from checkout `root` must leave the session alone, if it must: the
 * driver is one per user, so another checkout's agent may still be using it.
 */
export function stopRefusal(
  state: State,
  root: string,
  running: (driver: number) => boolean,
): string | undefined {
  const { root: owner, driver, session } = state;
  if (!owner || owner === root) return undefined;
  // With no valid driver, its session, if it has one, may still be in use.
  if (driver === undefined) {
    return session
      ? `Glyph was started from ${owner} and has a session; stop it there, or delete glyph-drive.json in the driver's run folder if nothing runs.`
      : undefined;
  }
  if (!running(driver)) return undefined;
  return `Glyph was started from ${owner} and is still running; stop it there, or end it with \`kill -- -${driver}\`.`;
}

/**
 * Why a command other than `start` and `stop`, run from checkout `root`, must
 * leave the session alone, if it must: another checkout's agent started it.
 */
export function sessionRefusal(state: State, root: string): string | undefined {
  if (!state.root || state.root === root) return undefined;
  return `Glyph was started from ${state.root}; drive it from there, or \`stop\` it once it is done.`;
}
