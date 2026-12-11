import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { killGroup, removeProfile } from "./appProcesses.ts";
import { binary, ensurePortFree } from "./driverHost.ts";
import { clearOwnState, parseState, type State } from "./driveState.ts";
import {
  appEnv,
  appProfile,
  DRIVER_URL,
  execute,
  newSession,
  request,
  waitFor,
} from "./harness.ts";
import { hiddenDisplayEnv } from "./hiddenDisplay.ts";

/** Where the driver keeps its session state and log. */
export type RunFiles = { state: string; log: string };

/**
 * Launch the app on `documents` and record the session in `files.state`, which
 * a second start finds taken. A failed start ends what it launched and clears
 * its state.
 */
export async function startApp(documents: string[], files: RunFiles, root: string): Promise<void> {
  // Taken first and exclusively, so a second start refuses instead of racing this one.
  let taken: number;
  try {
    taken = openSync(files.state, "wx", 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error("Glyph is already running, or a start was interrupted; `stop` first.");
  }
  const start = randomUUID();
  writeFileSync(taken, JSON.stringify({ root, start }));
  closeSync(taken);
  // Written whole through a rename, so `stop` never reads half a state. A `stop` that came during this start
  // removed the file: the start fails, ending what it launched, rather than bring it back. One landing
  // between this check and the rename leaves a running app with a true state, which a second `stop` ends; a
  // newer start landing there has its state replaced, and its own next record then fails and ends its app.
  const record = (state: State) => {
    const current = existsSync(files.state) ? parseState(readFileSync(files.state, "utf8")) : {};
    if (current.start !== start) throw new Error("Glyph was stopped while it started.");
    writeFileSync(`${files.state}.new`, JSON.stringify({ ...state, start }), { mode: 0o600 });
    renameSync(`${files.state}.new`, files.state);
  };
  let pid: number | undefined;
  let profile: string | undefined;
  try {
    await ensurePortFree(Number(new URL(DRIVER_URL).port));
    const application = binary();
    const log = openSync(files.log, "w", 0o600);
    const env = appEnv();
    profile = appProfile();
    // The app gets its own hidden display, so it never takes the user's focus,
    // and the driver's session bus, which the single-instance plugin uses: a
    // second dbus-run-session would split them.
    const driver = spawn(
      "xvfb-run",
      ["--auto-servernum", "dbus-run-session", "--", "tauri-driver"],
      {
        detached: true,
        stdio: ["ignore", log, log],
        // xvfb-run keeps its display's key in a temp folder it leaves when
        // killed, so that folder is made inside the profile, which stop removes.
        env: { ...hiddenDisplayEnv(env), TMPDIR: profile },
      },
    );
    driver.unref();
    const stopped = new Promise<never>((_, reject) => {
      driver.once("error", (error) =>
        reject(new Error(`Could not run xvfb-run (${error.message}); see the run-glyph skill.`)),
      );
      driver.once("exit", (code, signal) =>
        reject(
          new Error(
            `The driver stopped (${code ?? signal}) before Glyph started; see ${files.log}.`,
          ),
        ),
      );
    });
    const unlessStopped = <T>(step: Promise<T>) => Promise.race([stopped, step]);
    pid = driver.pid ?? (await stopped);
    // Recorded at once, so `stop` can end the driver even if this start is interrupted.
    record({ root, driver: pid, profile });
    await unlessStopped(
      waitFor(`tauri-driver to listen (log: ${files.log})`, () =>
        request<{ ready: boolean }>("GET", "/status").then((status) => status.ready),
      ),
    );
    const session = await unlessStopped(
      newSession(
        application,
        documents.map((file) => path.resolve(file)),
      ),
    );
    record({ root, driver: pid, profile, session });
    await unlessStopped(
      waitFor("the window to render (a `pnpm tauri dev` build stays blank)", () =>
        execute<boolean>(
          session,
          "return document.querySelector('#root > :not(#splash)') !== null",
        ),
      ),
    );
    // Under xvfb the window shown after startup keeps a 0x0 viewport until it is
    // sized, and the driver then refuses every click as "element not interactable".
    await unlessStopped(
      request("POST", `/session/${session}/window/rect`, { width: 1280, height: 800 }),
    );
    await unlessStopped(
      waitFor("the window to take its size", () =>
        execute<boolean>(session, "return window.innerWidth > 0"),
      ),
    );
    console.log(`Glyph is running: ${path.relative(root, application)}, session ${session}.`);
  } catch (error) {
    if (pid !== undefined) await killGroup(pid, profile);
    clearOwnState(files.state, start);
    if (profile) await removeProfile(profile);
    throw error;
  }
}
