import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { connect } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

// What the driver needs from the machine: the build to run and a free port.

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
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const built = process.env.GLYPH_BIN
    ? [process.env.GLYPH_BIN]
    : ["release", "debug"]
        .map((profile) => path.join(root, "src-tauri", "target", profile, "glyph"))
        .filter((file) => existsSync(file))
        .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (built.length === 0)
    throw new Error("No Glyph build; run `pnpm tauri build --debug --no-bundle`.");
  if (!existsSync(built[0])) throw new Error(`GLYPH_BIN names no file: ${built[0]}.`);
  const sources = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...BUILD_INPUTS],
    { cwd: root, encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => file && !/\.(test|spec)\.|(^|\/)tests?\/|(^|\/)tests\.rs$/.test(file))
    .map((file) => path.join(root, file))
    .filter((file) => existsSync(file));
  const newest = Math.max(...sources.map((file) => statSync(file).mtimeMs));
  if (newest > statSync(built[0]).mtimeMs) {
    console.error(`${built[0]} is older than the source: rebuild, or this drives the old code.`);
  }
  return built[0];
}

/** Whether anything accepts connections on `port`, HTTP or not. */
function portTaken(port: number): Promise<boolean> {
  const socket = connect({ host: "127.0.0.1", port });
  socket.setTimeout(2_000);
  return new Promise<boolean>((resolve) => {
    socket.once("connect", () => resolve(true));
    socket.once("timeout", () => resolve(true));
    socket.once("error", () => resolve(false));
  }).finally(() => socket.destroy());
}

/** Refuse a taken `port`: another driver there would take this run's commands and run its own app. */
export async function ensurePortFree(port: number): Promise<void> {
  if (await portTaken(port))
    throw new Error(`Something already listens on port ${port}; stop it first.`);
}
