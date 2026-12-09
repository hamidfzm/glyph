import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Settings } from "@/lib/settings";
import { PROFILE_PREFIX } from "./appProfile.ts";
import { ensurePortFree } from "./driverHost.ts";

// tauri-driver proxies the W3C WebDriver protocol to the platform's native
// driver (WebKitWebDriver on Linux, msedgedriver on Windows), which launches
// the binary itself. The smoke and the driver need a handful of endpoints, so
// this is a raw client over fetch rather than a WebDriver library.
export const DRIVER_URL = "http://127.0.0.1:4444";
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

let profile: { dir: string; env: NodeJS.ProcessEnv } | undefined;

// Typed against Settings, so a renamed key fails typecheck instead of being ignored at launch.
const SEED = {
  appearance: { locale: "en" },
  behavior: { defaultAppPrompt: "never", checkForUpdates: false },
  privacy: { errorReportingPrompt: "declined" },
} satisfies { [Section in keyof Settings]?: Partial<Settings[Section]> };

/**
 * Environment for every process the suite launches (tauri-driver, and through
 * it the app, plus the second instance): a throwaway profile so local runs
 * never touch the developer's real Glyph settings or session. The XDG
 * overrides isolate Linux; Windows resolves its dirs through known-folder
 * APIs and ignores them. The seeded settings pin the UI language, since the
 * "Edit mode" selector reads the aria-label and locale "system" would follow
 * the host OS language, and answer the first-run prompts and turn off the
 * update check, whose banners would otherwise sit over the top of every
 * screenshot (the check would also call GitHub). Made on first use,
 * so importing the harness makes no profile.
 */
export function appEnv(): NodeJS.ProcessEnv {
  profile ??= makeProfile();
  return profile.env;
}

/** The folder `appEnv` made, for whoever removes it. */
export function appProfile(): string {
  profile ??= makeProfile();
  return profile.dir;
}

function makeProfile(): { dir: string; env: NodeJS.ProcessEnv } {
  const dir = mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX));
  const dataDir = path.join(dir, "data", "com.hamidfzm.glyph");
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(path.join(dataDir, "settings.json"), JSON.stringify({ settings: SEED }));
  return {
    dir,
    env: {
      ...process.env,
      XDG_CONFIG_HOME: path.join(dir, "config"),
      XDG_DATA_HOME: path.join(dir, "data"),
      XDG_CACHE_HOME: path.join(dir, "cache"),
    },
  };
}

/** `GLYPH_BIN`, else the release build. Release-only: the single-instance plugin is release-gated (lib.rs). */
export function resolveBinary(): string {
  const exe = process.platform === "win32" ? ".exe" : "";
  const candidates = [
    process.env.GLYPH_BIN,
    path.join(REPO_ROOT, "src-tauri", "target", "release", `glyph${exe}`),
  ].filter((candidate): candidate is string => Boolean(candidate));
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(
      `No Glyph release binary found; run \`pnpm tauri build --no-bundle\` or set GLYPH_BIN. Looked in:\n${candidates.join("\n")}`,
    );
  }
  return found;
}

/** Poll `probe` until it resolves truthy; throws with the last result on timeout. */
export async function waitFor<T>(
  what: string,
  probe: () => Promise<T>,
  timeoutMs = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value) return value;
      last = value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for ${what}; last result: ${String(last)}`,
  );
}

/** Spawn `tauri-driver` (from PATH) and wait until it accepts connections. */
export async function startDriver(): Promise<ChildProcess> {
  // A `drive.ts` session on the port would answer the status probe below for this driver.
  await ensurePortFree(Number(new URL(DRIVER_URL).port));
  const driver = spawn("tauri-driver", [], {
    stdio: ["ignore", "inherit", "inherit"],
    env: appEnv(),
  });
  // tauri-driver exits immediately when its native driver is missing or the
  // ports are busy; surface that instead of a 15s "fetch failed" timeout.
  const driverStopped = new Promise<never>((_, reject) => {
    driver.once("error", (error) =>
      reject(
        new Error(
          `Could not start tauri-driver (cargo install tauri-driver --locked): ${error.message}`,
        ),
      ),
    );
    driver.once("exit", (code, signal) =>
      reject(
        new Error(
          `tauri-driver exited (${code ?? signal}) before listening; is WebKitWebDriver/msedgedriver installed and are ports 4444/4445 free?`,
        ),
      ),
    );
  });
  await Promise.race([
    driverStopped,
    waitFor(
      "tauri-driver to listen",
      () =>
        fetch(`${DRIVER_URL}/status`, { signal: AbortSignal.timeout(2_000) }).then((res) => res.ok),
      15_000,
    ),
  ]);
  return driver;
}

export async function request<T>(method: string, route: string, body?: unknown): Promise<T> {
  const response = await fetch(`${DRIVER_URL}${route}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  let value: unknown = text;
  try {
    value = JSON.parse(text).value;
  } catch {
    // Non-JSON error body (e.g. a driver stack trace); keep the raw text.
  }
  if (!response.ok) {
    const detail = typeof value === "string" ? value : JSON.stringify(value);
    throw new Error(`${method} ${route} -> ${response.status}: ${detail}`);
  }
  return value as T;
}

/** Launch `application` with `args` through the driver; resolves to the session id. */
export async function newSession(application: string, args: string[]): Promise<string> {
  const { sessionId } = await request<{ sessionId: string }>("POST", "/session", {
    capabilities: { alwaysMatch: { "tauri:options": { application, args } } },
  });
  return sessionId;
}

/** Run `script` (a function body; use `return`) in the app's webview. */
export function execute<T>(sessionId: string, script: string): Promise<T> {
  return request<T>("POST", `/session/${sessionId}/execute/sync`, { script, args: [] });
}

/** Close the session, which also quits the app the driver launched. */
export function deleteSession(sessionId: string): Promise<void> {
  return request<void>("DELETE", `/session/${sessionId}`);
}
