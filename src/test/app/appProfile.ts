import os from "node:os";
import path from "node:path";

export const PROFILE_PREFIX = "glyph-smoke-";

/** Whether `dir` is a profile the harness makes, so nothing else is ever deleted as one. */
export function isAppProfile(dir: unknown): dir is string {
  if (typeof dir !== "string" || !dir) return false;
  const resolved = path.resolve(dir);
  return (
    path.dirname(resolved) === os.tmpdir() && path.basename(resolved).startsWith(PROFILE_PREFIX)
  );
}
