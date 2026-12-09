import { execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isAppProfile } from "./appProfile.ts";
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
const USAGE = `node src/test/app/drive.ts <command>
  start [file ...]     launch Glyph opening these files (fresh profile, hidden display)
  click <css>          click the first element matching the selector
  type <css> <text>    type text into an element
  keys <combo>         press keys, e.g. Control+k, Shift+Tab, Escape
  text [css]           print an element's visible text (default: body)
  eval <js>            run a function body in the window and print what it returns
  shot <file.png>      screenshot the window
  stop                 quit the app and the driver`;

// How many arguments each command takes: [fewest, most].
const ARITY: Record<string, [number, number]> = {
  start: [0, Number.POSITIVE_INFINITY],
  click: [1, 1],
  type: [2, 2],
  keys: [1, 1],
  text: [0, 1],
  eval: [1, 1],
  shot: [1, 1],
  stop: [0, 0],
};

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
// Per user where the session has a runtime dir, rather than the shared temp folder.
const RUN_DIR = process.env.XDG_RUNTIME_DIR ?? os.tmpdir();
const STATE = path.join(RUN_DIR, "glyph-drive.json");
const LOG = path.join(RUN_DIR, "glyph-drive.log");
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
// WebDriver's code points for the keys that are not a character.
const KEYS: Record<string, string> = {
  Control: "\uE009",
  Shift: "\uE008",
  Alt: "\uE00A",
  Meta: "\uE03D",
  Enter: "\uE007",
  Escape: "\uE00C",
  Tab: "\uE004",
  Backspace: "\uE003",
  Delete: "\uE017",
  Space: "\uE00D",
  ArrowUp: "\uE013",
  ArrowDown: "\uE015",
  ArrowLeft: "\uE012",
  ArrowRight: "\uE014",
  Home: "\uE011",
  End: "\uE010",
  PageUp: "\uE00E",
  PageDown: "\uE00F",
};

type State = { session: string; driver: number; profile: string };

// What a build is made from: the app, its config and the frontend build setup.
// src-tauri/gen is what a build writes, so it is always newer than the binary.
const BUILD_INPUTS = [
  "src",
  "src-tauri",
  ":(exclude)src-tauri/gen",
  "index.html",
  "package.json",
  "vite.config.ts",
];

/** `GLYPH_BIN`, else the newer of the release and debug builds, warning when the source is newer still. */
function binary(): string {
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
    .filter((file) => file && !/\.(test|spec)\.|(^|\/)tests?\//.test(file))
    .map((file) => path.join(ROOT, file))
    .filter((file) => existsSync(file));
  const newest = Math.max(...sources.map((file) => statSync(file).mtimeMs));
  if (newest > statSync(built[0]).mtimeMs) {
    console.error(`${built[0]} is older than the source: rebuild, or this drives the old code.`);
  }
  return built[0];
}

/** End the process group `pid` leads, if that is still the driver's xvfb-run and not a reused pid. */
function killGroup(pid: number): void {
  try {
    if (!readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("xvfb-run")) return;
    // The negative pid reaches the whole group: xvfb-run, Xvfb, the bus and the driver.
    process.kill(-pid);
  } catch {
    // Already gone.
  }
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

function state(): State {
  if (!existsSync(STATE)) throw new Error("Glyph is not running; `start` it first.");
  // Without XDG_RUNTIME_DIR the file sits in the shared temp folder, where anyone can write one.
  if (statSync(STATE).uid !== process.getuid?.()) {
    throw new Error(`${STATE} belongs to another user; remove it.`);
  }
  const text = readFileSync(STATE, "utf8");
  if (!text) throw new Error("Glyph is still starting.");
  return JSON.parse(text);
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
  let lock: number;
  try {
    lock = openSync(STATE, "wx", 0o600);
  } catch {
    throw new Error("Glyph is already running; `stop` it first.");
  }
  let pid: number | undefined;
  let profile: string | undefined;
  try {
    // Another driver on the port would take this one's commands and run its own app.
    const port = Number(new URL(DRIVER_URL).port);
    if (await portTaken(port))
      throw new Error(`Something already listens on port ${port}; stop it first.`);
    const application = binary();
    const log = openSync(LOG, "w");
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
    pid = driver.pid ?? (await stopped);
    await Promise.race([
      stopped,
      waitFor(`tauri-driver to listen (log: ${LOG})`, () =>
        request<{ ready: boolean }>("GET", "/status").then((status) => status.ready),
      ),
    ]);
    const session = await Promise.race([
      stopped,
      newSession(
        application,
        files.map((file) => path.resolve(file)),
      ),
    ]);
    writeFileSync(lock, JSON.stringify({ session, driver: pid, profile } satisfies State));
    await waitFor("the window to render", () =>
      execute<boolean>(session, "return document.querySelector('#root > :not(#splash)') !== null"),
    );
    // Under xvfb the window shown after startup keeps a 0x0 viewport until it is
    // sized, and the driver then refuses every click as "element not interactable".
    await request("POST", `/session/${session}/window/rect`, { width: 1280, height: 800 });
    await waitFor("the window to take its size", () =>
      execute<boolean>(session, "return window.innerWidth > 0"),
    );
    console.log(`Glyph is running: ${path.relative(ROOT, application)}, session ${session}.`);
  } catch (error) {
    if (pid !== undefined) killGroup(pid);
    rmSync(STATE, { force: true });
    if (profile) rmSync(profile, { recursive: true, force: true });
    throw error;
  } finally {
    closeSync(lock);
  }
}

async function keys(session: string, combo: string): Promise<void> {
  const values = combo.split("+").map((name) => {
    if (name.length === 1) return name;
    if (KEYS[name]) return KEYS[name];
    throw new Error(`Unknown key "${name}"; use one character or ${Object.keys(KEYS).join(", ")}.`);
  });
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
    await deleteSession(session);
  } finally {
    killGroup(driver);
    rmSync(STATE);
    // The state file names the profile, so only a folder the harness makes is deleted.
    if (isAppProfile(profile)) rmSync(profile, { recursive: true, force: true });
  }
}

async function main([command, ...args]: string[]): Promise<void> {
  const arity = ARITY[command];
  if (!arity || args.length < arity[0] || args.length > arity[1]) {
    if (command) {
      console.error(USAGE);
      process.exitCode = 1;
    } else console.log(USAGE);
    return;
  }
  if (command === "start") return start(args);
  if (command === "stop") return stop();
  const { session } = state();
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
