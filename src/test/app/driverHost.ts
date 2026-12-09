import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { connect } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

// What the driver needs from the machine: the build to run, a free port, and
// a way to end the process group it started.

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

// What a build is made from: the app, its config and the frontend build setup.
// src-tauri/gen is what a build writes, so it is always newer than the binary.
const BUILD_INPUTS = [
  "src",
  "src-tauri",
  ":(exclude)src-tauri/gen",
  "public",
  "index.html",
  "package.json",
  "tsconfig.json",
  "vite.config.ts",
];

/** `GLYPH_BIN`, else the newer of the release and debug builds, warning when the source is newer still. */
export function binary(): string {
  const built = process.env.GLYPH_BIN
    ? [process.env.GLYPH_BIN]
    : ["release", "debug"]
        .map((profile) => path.join(ROOT, "src-tauri", "target", profile, "glyph"))
        .filter((file) => existsSync(file))
        .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (built.length === 0)
    throw new Error("No Glyph build; run `pnpm tauri build --debug --no-bundle`.");
  if (!existsSync(built[0])) throw new Error(`GLYPH_BIN names no file: ${built[0]}.`);
  const sources = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...BUILD_INPUTS],
    { cwd: ROOT, encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => file && !/\.(test|spec)\.|(^|\/)tests?\/|(^|\/)tests\.rs$/.test(file))
    .map((file) => path.join(ROOT, file))
    .filter((file) => existsSync(file));
  const newest = Math.max(...sources.map((file) => statSync(file).mtimeMs));
  if (newest > statSync(built[0]).mtimeMs) {
    console.error(`${built[0]} is older than the source: rebuild, or this drives the old code.`);
  }
  return built[0];
}

/** End the process group `pid` leads, if that is still the driver's xvfb-run and not a reused pid. */
export function killGroup(pid: number): void {
  try {
    if (!readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("xvfb-run")) return;
    // The negative pid reaches the whole group: xvfb-run, Xvfb, the bus and the driver.
    process.kill(-pid);
  } catch {
    // Already gone.
  }
}

/** Whether anything accepts connections on `port`, HTTP or not. */
export function portTaken(port: number): Promise<boolean> {
  const socket = connect({ host: "127.0.0.1", port });
  socket.setTimeout(2_000);
  return new Promise<boolean>((resolve) => {
    socket.once("connect", () => resolve(true));
    socket.once("timeout", () => resolve(true));
    socket.once("error", () => resolve(false));
  }).finally(() => socket.destroy());
}
