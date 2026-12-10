import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { driverRunning, killGroup, removeProfile } from "./appProcesses.ts";
import { isAppProfile } from "./appProfile.ts";
import { acceptsArguments, keyValues, USAGE } from "./driverInput.ts";
import { parseState, runDir, type State, sessionRefusal, stopRefusal } from "./driveState.ts";
import { deleteSession, execute, request, waitFor } from "./harness.ts";
import { type RunFiles, startApp } from "./startApp.ts";

// Drive the built app the way a user does, one action per call, so an agent
// can act, look at the screenshot, and decide the next step. The driver and
// the app outlive each call: `start` records the session and `stop` ends both.
// The run-glyph skill (.claude/skills/run-glyph) is the guide.

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";

/** The state and log files, in a folder made on first use, so the usage text makes none. */
function runFiles(): RunFiles {
  const dir = runDir();
  return { state: path.join(dir, "glyph-drive.json"), log: path.join(dir, "glyph-drive.log") };
}

function state(file: string): State {
  if (!existsSync(file)) throw new Error("Glyph is not running; `start` it first.");
  return parseState(readFileSync(file, "utf8"));
}

function openSession(file: string): string {
  const current = state(file);
  const refusal = sessionRefusal(current, ROOT);
  if (refusal) throw new Error(refusal);
  const { session } = current;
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

/** End the session `file` records, its driver's group and its profile, unless another checkout's is still running. */
export async function stop(file: string): Promise<void> {
  const current = state(file);
  const refusal = stopRefusal(current, ROOT, (driver) => driverRunning(driver, current.profile));
  if (refusal) throw new Error(refusal);
  const { session, driver, profile } = current;
  try {
    if (session) await deleteSession(session);
  } catch {
    // A driver that already died took its session with it; the group is ended below either way.
  } finally {
    if (driver !== undefined) await killGroup(driver, profile);
    rmSync(file, { force: true });
    // The state file names the profile, so only a folder the harness makes is deleted.
    if (isAppProfile(profile)) await removeProfile(profile);
  }
}

/** Run one driver command, as `node src/test/app/drive.ts <command> [args]` does. */
export async function main([command, ...args]: string[]): Promise<void> {
  if (!acceptsArguments(command, args.length)) {
    if (command) {
      console.error(USAGE);
      process.exitCode = 1;
    } else console.log(USAGE);
    return;
  }
  if (process.platform !== "linux")
    throw new Error(
      "The driver runs on Linux only: elsewhere the window would open on the desktop.",
    );
  const files = runFiles();
  if (command === "start") return startApp(args, files, ROOT);
  if (command === "stop") return stop(files.state);
  const session = openSession(files.state);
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

// Run as a command, not when a test imports it. Both real paths, since Node runs a symlink by its target unless
// told to keep it; a name that is no file (`-`) is never this one.
const entry =
  process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : undefined;
if (entry === realpathSync(fileURLToPath(import.meta.url))) {
  await main(process.argv.slice(2)).catch((error: Error) => {
    console.error(error.message);
    // Exit now: a wait the failure overtook would otherwise hold the process until it times out.
    process.exit(1);
  });
}
