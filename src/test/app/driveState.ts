import { lstatSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** What `start` recorded: the driver's process group and profile once launched, the session once open. */
export type State = { driver?: number; profile?: string; session?: string };

/**
 * A folder only this user can write, for the state and log files: the session's
 * runtime dir, else a private one in the temp folder, whose shared top level
 * anyone could plant a file or link in.
 */
export function runDir(env = process.env, tmp = os.tmpdir()): string {
  if (env.XDG_RUNTIME_DIR) return env.XDG_RUNTIME_DIR;
  const uid = process.getuid?.();
  const dir = path.join(tmp, `glyph-drive-${uid}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const entry = lstatSync(dir);
  if (!entry.isDirectory() || entry.uid !== uid || (entry.mode & 0o077) !== 0) {
    throw new Error(`${dir} is not a folder only you can write; remove it.`);
  }
  return dir;
}

/** The state file's text; an empty file, which an interrupted start leaves, is an empty state. */
export function parseState(text: string): State {
  if (!text.trim()) return {};
  const value = JSON.parse(text);
  return {
    driver: Number.isInteger(value.driver) ? value.driver : undefined,
    profile: typeof value.profile === "string" ? value.profile : undefined,
    session: typeof value.session === "string" ? value.session : undefined,
  };
}
