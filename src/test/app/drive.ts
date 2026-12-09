import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isAppProfile } from "./appProfile.ts";
import { binary, killGroup, portTaken } from "./driverHost.ts";
import { acceptsArguments, keyValues, USAGE } from "./driverInput.ts";
import { parseState, runDir, type State } from "./driveState.ts";
import {
  appEnv,
  appProfile,
  DRIVER_URL,
  deleteSession,
  execute,
  newSession,
  request,
  waitFor,
} from "./harness.ts";
import { hiddenDisplayEnv } from "./hiddenDisplay.ts";

// Drive the built app the way a user does, one action per call, so an agent
// can act, look at the screenshot, and decide the next step. The driver and
// the app outlive each call: `start` records the session and `stop` ends both.
// The run-glyph skill (.claude/skills/run-glyph) is the guide.

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const RUN_DIR = runDir();
const STATE = path.join(RUN_DIR, "glyph-drive.json");
const LOG = path.join(RUN_DIR, "glyph-drive.log");
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";

function state(): State {
  if (!existsSync(STATE)) throw new Error("Glyph is not running; `start` it first.");
  return parseState(readFileSync(STATE, "utf8"));
}

function openSession(): string {
  const { session } = state();
  if (!session)
    throw new Error("Glyph is still starting, or a start was interrupted: `stop` clears it.");
  return session;
}

async function element(session: string, selector: string): Promise<string> {
  const found = await waitFor(
    `an element matching ${selector}`,
    () =>
      request<Record<string, string>>("POST", `/session/${session}/element`, {
        using: "css selector",
        value: selector,
      }),
    5_000,
  );
  return found[ELEMENT];
}

async function start(files: string[]): Promise<void> {
  if (process.platform !== "linux")
    throw new Error(
      "The driver runs on Linux only: elsewhere the window would open on the desktop.",
    );
  // Taken first and exclusively, so a second start refuses instead of racing this one.
  try {
    closeSync(openSync(STATE, "wx", 0o600));
  } catch {
    throw new Error("Glyph is already running, or a start was interrupted; `stop` first.");
  }
  let pid: number | undefined;
  let profile: string | undefined;
  try {
    // Another driver on the port would take this one's commands and run its own app.
    const port = Number(new URL(DRIVER_URL).port);
    if (await portTaken(port))
      throw new Error(`Something already listens on port ${port}; stop it first.`);
    const application = binary();
    const log = openSync(LOG, "w", 0o600);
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
        env: hiddenDisplayEnv(env),
      },
    );
    driver.unref();
    const stopped = new Promise<never>((_, reject) => {
      driver.once("error", (error) =>
        reject(new Error(`Could not run xvfb-run (${error.message}); see the run-glyph skill.`)),
      );
      driver.once("exit", (code, signal) =>
        reject(
          new Error(`The driver stopped (${code ?? signal}) before Glyph started; see ${LOG}.`),
        ),
      );
    });
    const unlessStopped = <T>(step: Promise<T>) => Promise.race([stopped, step]);
    pid = driver.pid ?? (await stopped);
    // Recorded at once, so `stop` can end the driver even if this start is interrupted.
    writeFileSync(STATE, JSON.stringify({ driver: pid, profile } satisfies State));
    await unlessStopped(
      waitFor(`tauri-driver to listen (log: ${LOG})`, () =>
        request<{ ready: boolean }>("GET", "/status").then((status) => status.ready),
      ),
    );
    const session = await unlessStopped(
      newSession(
        application,
        files.map((file) => path.resolve(file)),
      ),
    );
    writeFileSync(STATE, JSON.stringify({ driver: pid, profile, session } satisfies State));
    await unlessStopped(
      waitFor("the window to render", () =>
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
    console.log(`Glyph is running: ${path.relative(ROOT, application)}, session ${session}.`);
  } catch (error) {
    if (pid !== undefined) killGroup(pid);
    rmSync(STATE, { force: true });
    if (profile) rmSync(profile, { recursive: true, force: true });
    throw error;
  }
}

async function keys(session: string, combo: string): Promise<void> {
  const values = keyValues(combo);
  const actions = [
    ...values.map((value) => ({ type: "keyDown", value })),
    ...[...values].reverse().map((value) => ({ type: "keyUp", value })),
  ];
  await request("POST", `/session/${session}/actions`, {
    actions: [{ type: "key", id: "keyboard", actions }],
  });
}

async function stop(): Promise<void> {
  const { session, driver, profile } = state();
  try {
    if (session) await deleteSession(session);
  } finally {
    if (driver !== undefined) killGroup(driver);
    rmSync(STATE, { force: true });
    // The state file names the profile, so only a folder the harness makes is deleted.
    if (isAppProfile(profile)) rmSync(profile, { recursive: true, force: true });
  }
}

async function main([command, ...args]: string[]): Promise<void> {
  if (!acceptsArguments(command, args.length)) {
    if (command) {
      console.error(USAGE);
      process.exitCode = 1;
    } else console.log(USAGE);
    return;
  }
  if (command === "start") return start(args);
  if (command === "stop") return stop();
  const session = openSession();
  switch (command) {
    case "click":
      await request(
        "POST",
        `/session/${session}/element/${await element(session, args[0])}/click`,
        {},
      );
      return;
    case "type":
      await request(
        "POST",
        `/session/${session}/element/${await element(session, args[0])}/value`,
        {
          text: args[1],
        },
      );
      return;
    case "keys":
      return keys(session, args[0]);
    case "text": {
      const id = await element(session, args[0] ?? "body");
      console.log(await request<string>("GET", `/session/${session}/element/${id}/text`));
      return;
    }
    case "eval":
      console.log(JSON.stringify(await execute(session, args[0]), null, 2));
      return;
    case "shot": {
      const png = await request<string>("GET", `/session/${session}/screenshot`);
      writeFileSync(args[0], Buffer.from(png, "base64"));
      console.log(path.resolve(args[0]));
    }
  }
}

await main(process.argv.slice(2)).catch((error: Error) => {
  console.error(error.message);
  // Exit now: a wait the failure overtook would otherwise hold the process until it times out.
  process.exit(1);
});
