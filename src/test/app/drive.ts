import { spawn } from "node:child_process";
import {
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appEnv, deleteSession, execute, newSession, request, waitFor } from "./harness.ts";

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

const COMMANDS = ["start", "click", "type", "keys", "text", "eval", "shot", "stop"];

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const STATE = path.join(os.tmpdir(), "glyph-drive.json");
const LOG = path.join(os.tmpdir(), "glyph-drive.log");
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

type State = { session: string; driver: number };

/** `GLYPH_BIN`, else the newer of the release and debug builds, warning when the source is newer still. */
function binary(): string {
  if (process.env.GLYPH_BIN) return process.env.GLYPH_BIN;
  const built = ["release", "debug"]
    .map((profile) => path.join(ROOT, "src-tauri", "target", profile, "glyph"))
    .filter((file) => existsSync(file))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (built.length === 0)
    throw new Error("No Glyph build; run `pnpm tauri build --debug --no-bundle`.");
  const source = ["src", "src-tauri/src"].flatMap((dir) =>
    readdirSync(path.join(ROOT, dir), { recursive: true, encoding: "utf8" })
      .filter((file) => !/\.(test|spec)\.|^test\//.test(file))
      .map((file) => statSync(path.join(ROOT, dir, file)))
      .filter((entry) => entry.isFile())
      .map((entry) => entry.mtimeMs),
  );
  if (Math.max(...source) > statSync(built[0]).mtimeMs) {
    console.error(`${built[0]} is older than the source: rebuild, or this drives the old code.`);
  }
  return built[0];
}

function state(): State {
  if (!existsSync(STATE)) throw new Error("Glyph is not running; `start` it first.");
  return JSON.parse(readFileSync(STATE, "utf8"));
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
  if (existsSync(STATE)) throw new Error("Glyph is already running; `stop` it first.");
  const application = binary();
  const log = openSync(LOG, "w");
  // The app gets its own hidden display, so it never takes the user's focus,
  // and the driver's session bus, which the single-instance plugin uses: a
  // second dbus-run-session would split them.
  const driver = spawn("xvfb-run", ["--auto-servernum", "dbus-run-session", "--", "tauri-driver"], {
    detached: true,
    stdio: ["ignore", log, log],
    env: { ...appEnv(), WEBKIT_DISABLE_COMPOSITING_MODE: "1" },
  });
  driver.unref();
  if (driver.pid === undefined) throw new Error("Could not run xvfb-run; see the run-glyph skill.");
  try {
    await waitFor(`tauri-driver to listen (log: ${LOG})`, () =>
      request<{ ready: boolean }>("GET", "/status").then((status) => status.ready),
    );
    const session = await newSession(
      application,
      files.map((file) => path.resolve(file)),
    );
    writeFileSync(STATE, JSON.stringify({ session, driver: driver.pid }));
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
    process.kill(-driver.pid);
    rmSync(STATE, { force: true });
    throw error;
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
  const { session, driver } = state();
  try {
    await deleteSession(session);
  } finally {
    // The negative pid reaches the whole group: xvfb-run, Xvfb, the bus and the driver.
    try {
      process.kill(-driver);
    } catch {
      // Already gone.
    }
    rmSync(STATE);
  }
}

async function main([command, ...args]: string[]): Promise<void> {
  if (!COMMANDS.includes(command)) {
    console.log(USAGE);
    process.exitCode = command ? 1 : 0;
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
  process.exitCode = 1;
});
