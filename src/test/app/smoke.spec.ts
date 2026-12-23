import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { environHolds, removeProfile } from "./appProcesses.ts";
import {
  appEnv,
  appProfile,
  deleteSession,
  execute,
  newSession,
  resolveBinary,
  startDriver,
  waitFor,
} from "./harness.ts";

// Built-app smoke: launches the real binary over WebDriver (tauri-driver) and
// checks the things unit tests cannot see, because they need a real process
// launch under the production CSP: a CLI-arg document renders (cold start,
// commit 5714293 / #494), the editor is laid out on screen and holds the
// document under the production CSP (#390), a second launch reuses the
// running window (#189, #494), a launch naming several files opens every
// supported one (#881), on Linux every web process loads the media guard, a
// document's local audio plays through it and a remote file's redirect does not
// (#1171), and a sandboxed plugin's worker starts in its frame, which the
// navigation guard and the page's policy both have to let load.
// `pnpm test:app`; CI runs it on Linux under xvfb (see
// .github/actions/app-smoke). Needs a release binary: the single-instance
// plugin is release-only (lib.rs), so a --debug build cannot exercise the
// second-instance cases.

// macOS has no WebKit WebDriver, so tauri-driver cannot drive it there.
const skip = process.platform === "darwin" ? "no WebKit WebDriver on macOS" : false;

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const ALPHA = fixture("alpha.md");
const BETA = fixture("beta.md");
const GAMMA = fixture("gamma.md");
const DELTA = fixture("delta.md");
const EPSILON = fixture("epsilon.md");
const ZETA = fixture("zeta.md");
// A type Glyph refuses to open. One can still arrive beside the markdown
// files: a mixed selection dropped on the launcher, or `glyph *` in a terminal.
const UNSUPPORTED = fixture("unsupported.txt");

let driver: ChildProcess;
let session: string;

const renderedHeading = () =>
  execute<string>(session, "return document.querySelector('.markdown-body h1')?.textContent ?? ''");

/** File names of the open tabs, in strip order (each tab's title is its path). */
const openTabs = () =>
  execute<string[]>(
    session,
    "return Array.from(document.querySelectorAll('.tab-item'), (tab) => tab.title.split(/[\\\\/]/).pop())",
  );

/**
 * Launch Glyph again while the first instance is running. The single-instance
 * plugin makes that process hand its arguments to the running app and exit;
 * resolves to its exit code.
 */
function launchAgain(command: string, args: string[]): Promise<number | null> {
  const second = spawn(command, args, { stdio: "ignore", env: appEnv() });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      second.kill();
      reject(new Error("second instance did not exit within 10s"));
    }, 10_000);
    second.on("error", reject);
    second.on("exit", (exitCode) => {
      clearTimeout(timer);
      resolve(exitCode);
    });
  });
}

before(
  async () => {
    if (skip) return;
    driver = await startDriver();
    // A cold start naming several paths. The unsupported one comes first on
    // purpose: it used to sink the whole launch, and only the first supported
    // path ever opened.
    session = await newSession(resolveBinary(), [UNSUPPORTED, GAMMA, ALPHA]);
  },
  { timeout: 60_000 },
);

after(async () => {
  try {
    if (session) await deleteSession(session);
  } finally {
    driver?.kill();
    if (!skip) await removeProfile(appProfile());
  }
});

test("opens every supported file passed as a CLI argument", { skip }, async () => {
  // The last one named ends up active, so its heading is the one rendered.
  await waitFor("the alpha heading to render", async () => {
    return (await renderedHeading()).trim() === "Alpha smoke document";
  });
  assert.deepEqual(await openTabs(), ["gamma.md", "alpha.md"]);
});

// WebKit loads the media guard (src-tauri/src/media_guard.rs) into a web
// process from the directory its window names; one that has not mapped it
// lets a remote video redirect GStreamer to a local file.
const skipNotLinux =
  skip || (process.platform === "linux" ? false : "the media guard is Linux only");

test("every web process of the app loads the media guard", { skip: skipNotLinux }, () => {
  const read = (file: string) => {
    try {
      return readFileSync(file, "utf8");
    } catch {
      return "";
    }
  };
  const webProcesses = readdirSync("/proc").filter(
    (pid) =>
      /^\d+$/.test(pid) &&
      path.basename(read(`/proc/${pid}/cmdline`).split("\0")[0]) === "WebKitWebProcess" &&
      environHolds(read(`/proc/${pid}/environ`), appProfile()),
  );
  assert.ok(webProcesses.length > 0, "no web process runs with the app's profile");
  for (const pid of webProcesses) {
    assert.match(
      read(`/proc/${pid}/maps`),
      /\/webkit-extensions\/libglyph_media_guard\.so$/m,
      `web process ${pid}`,
    );
  }
});

test("edit mode shows the document in the editor", { skip }, async () => {
  // Click the toggle rather than sending Ctrl+E: on Linux that accelerator
  // belongs to the native GTK menu, which synthesized WebDriver key events
  // may never reach.
  await execute(session, "document.querySelector('button[aria-label=\"Edit mode\"]').click()");
  await waitFor("the editor to show the alpha body", async () => {
    const text = await execute<string>(
      session,
      "return document.querySelector('.cm-content')?.textContent ?? ''",
    );
    return text.includes("Alpha body line one.");
  });
  // #390's failure mode: the CSP blocked CodeMirror's injected stylesheet, so
  // the content existed in the DOM but was laid out thousands of pixels below
  // the fold. The text check alone passes on that broken build; only layout
  // proves the injected styles applied. Glyph's own CSS never sets display on
  // .cm-editor, so flex can only come from CodeMirror's injected base theme.
  const editorDisplay = await execute<string>(
    session,
    "return getComputedStyle(document.querySelector('.cm-editor')).display",
  );
  assert.equal(editorDisplay, "flex", "CodeMirror's injected stylesheet did not apply (CSP?)");
  // Bound against the configured window height (tauri.conf.json, 720):
  // window.innerHeight reports 0 under xvfb for the hidden-then-revealed
  // window, and a healthy build puts the editor right under the tab bar
  // (top ~168 in CI) while the broken build measured ~6400.
  const contentTop = await execute<number>(
    session,
    "return document.querySelector('.cm-content').getBoundingClientRect().top",
  );
  assert.ok(
    contentTop >= 0 && contentTop < 720,
    `.cm-content is laid out off-screen (top ${contentTop})`,
  );
});

test("a second instance opens its file in the running window", { skip }, async () => {
  // If the second process opened its own window instead of handing BETA over,
  // this session (attached to the first window) would keep showing ALPHA and
  // the two tabs it started with.
  assert.equal(await launchAgain(resolveBinary(), [BETA]), 0);

  await waitFor("the beta heading to render in the same window", async () => {
    return (await renderedHeading()).trim() === "Beta smoke document";
  });
  const tabCount = await execute<number>(
    session,
    "return document.querySelectorAll('.tab-label').length",
  );
  assert.equal(tabCount, 3, "the handed-over file should open as a new tab in the same window");
});

test("a second instance opens every supported file it is given", { skip }, async () => {
  // What a file manager sends for `Exec=glyph %F` with several files selected,
  // one of them a type Glyph refuses.
  assert.equal(await launchAgain(resolveBinary(), [UNSUPPORTED, DELTA, EPSILON]), 0);

  await waitFor("the last file named to become the active tab", async () => {
    return (await renderedHeading()).trim() === "Epsilon smoke document";
  });
  assert.deepEqual(await openTabs(), ["gamma.md", "alpha.md", "beta.md", "delta.md", "epsilon.md"]);
});

test("a sandboxed plugin starts in a frame outside the app's origin", { skip }, async () => {
  // node --test resolves no @/ alias, so the app's modules are found by path.
  const sandboxModule = (name: string) =>
    import(new URL(`../../lib/plugins/sandbox/${name}.ts`, import.meta.url).href);
  const { buildSandboxFrame, spawnInFrame } = (await sandboxModule(
    "frame",
  )) as typeof import("@/lib/plugins/sandbox/frame");
  const { buildWorkerBootstrap } = (await sandboxModule(
    "bootstrap",
  )) as typeof import("@/lib/plugins/sandbox/bootstrap");
  const plugin = "export default { activate(ctx) { ctx.notify(self.origin); } };";

  // The spawner, frame and bootstrap from the source tree, run in the app's
  // page: what is under test is the built app's guard and policy.
  await execute(
    session,
    `const worker = (${spawnInFrame.toString()})(${JSON.stringify(buildWorkerBootstrap())}, ${JSON.stringify(buildSandboxFrame([]))});
    const said = (window.__sandboxSmoke = []);
    worker.onmessage = ({ data }) => said.push(data.type === "notify" ? data.message : data.type);
    worker.onerror = (message) => said.push("worker failed: " + message);
    worker.postMessage({ type: "init", source: ${JSON.stringify(plugin)}, apiVersion: "1.0.0", settings: {} });`,
  );
  const said = await waitFor("the plugin to activate in its worker", async () => {
    const messages = await execute<string[]>(session, "return window.__sandboxSmoke");
    const settled = messages.length >= 2 || messages.some((m) => m.startsWith("worker failed"));
    return settled && messages;
  });
  // The frame's origin, not the app's, then the bootstrap's report.
  assert.deepEqual(said, ["null", "activated"]);
});

// Node cannot put a byte that is not UTF-8 into argv, so a shell builds the
// argument; that is only portable on Linux, which is also where such file
// names (legacy encodings) actually turn up.
const skipNonUnicode = skip || (process.platform === "linux" ? false : "needs a POSIX shell");

test("a non-Unicode file name does not sink the launch", { skip: skipNonUnicode }, async () => {
  // The single-instance plugin panics on such an argument when it forwards,
  // so Glyph relaunches itself without it first. `\351` is a Latin-1 e-acute.
  const script = 'exec "$0" "$(printf \'caf\\351.md\')" "$1"';
  assert.equal(await launchAgain("sh", ["-c", script, resolveBinary(), ZETA]), 0);

  await waitFor("the file named beside it to open", async () => {
    return (await renderedHeading()).trim() === "Zeta smoke document";
  });
});

/** Silence as a WAV file: 8 kHz, mono, one byte a sample. */
function silentWav(seconds: number): Buffer {
  const samples = 8000 * seconds;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples, 40);
  return Buffer.concat([header, Buffer.alloc(samples, 0x80)]);
}

const AUDIO = "document.querySelector('.markdown-body audio')";

// WebKit hands asset:// media to GStreamer, so on Linux a local file reaches
// the player only through the media guard's own source and the app's answer to
// it (src-tauri/src/media_guard.rs), a path no unit test runs whole.
test("a document's local audio plays and seeks", { skip: skipNotLinux }, async () => {
  const dir = path.join(appProfile(), "media");
  mkdirSync(dir);
  writeFileSync(path.join(dir, "tone.wav"), silentWav(30));
  writeFileSync(path.join(dir, "media.md"), '# Media smoke\n\n<audio src="tone.wav"></audio>\n');
  assert.equal(await launchAgain(resolveBinary(), [path.join(dir, "media.md")]), 0);
  await waitFor("the player to get its file", () =>
    execute<boolean>(session, "return !!document.querySelector('.markdown-body audio[src]')"),
  );

  const state = () =>
    execute<{ time: number; seeking: boolean; duration: number; error: string | null }>(
      session,
      `const a = ${AUDIO}; return { time: a.currentTime, seeking: a.seeking, duration: a.duration, error: a.error && a.error.message };`,
    );
  await execute(session, `const a = ${AUDIO}; a.muted = true; a.play().catch(() => {});`);
  const playing = await waitFor("the audio to play", async () => {
    const now = await state();
    return (now.time > 0 || now.error !== null) && now;
  });
  assert.ok(playing);
  assert.equal(playing.error, null);
  assert.equal(Math.round(playing.duration), 30);
  for (const target of [20, 5]) {
    await execute(session, `${AUDIO}.currentTime = ${target};`);
    await waitFor(`playback to go on from ${target} s`, async () => {
      const now = await state();
      return !now.seeking && now.time > target && now.time < target + 10;
    });
  }
});

/** A QuickTime reference movie, which sends its player to `url`. */
function referenceMovie(url: string): Buffer {
  const atom = (kind: string, ...body: Buffer[]) => {
    const content = Buffer.concat(body);
    const head = Buffer.alloc(8);
    head.writeUInt32BE(8 + content.length);
    head.write(kind, 4);
    return Buffer.concat([head, content]);
  };
  const target = Buffer.from(`${url}\0`);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(target.length);
  const reference = atom("rdrf", Buffer.alloc(4), Buffer.from("url "), length, target);
  return Buffer.concat([
    atom("ftyp", Buffer.from("qt  \0\0\0\0qt  ")),
    atom("moov", atom("rmra", atom("rmda", reference))),
  ]);
}

// Plays the file the test above opened, through a redirect GStreamer follows
// itself. The one that has the key shows that the redirect arrives; a remote
// server knows only the URL without it.
test("a remote redirect plays no local file", { skip: skipNotLinux }, async () => {
  const local = await execute<string>(session, `return ${AUDIO}.src;`);
  const server = createServer((request, response) => {
    const movie = referenceMovie(request.url === "/keyed.mov" ? local : local.split("?")[0]);
    response.writeHead(200, { "content-type": "video/quicktime", "content-length": movie.length });
    response.end(movie);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const plays = async (file: string) => {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${file}`;
    // Eight players, since WebKit now and then resets one that is redirected to
    // another origin. A refusal need not reach them as an error either.
    await execute(
      session,
      `window.__mediaSmoke = Array.from({ length: 8 }, () => { const a = new Audio("${url}"); a.muted = true; a.play().catch(() => {}); return a; });`,
    );
    const played = "return window.__mediaSmoke.some((a) => a.currentTime > 0);";
    for (let tries = 0; tries < 20; tries++) {
      if (await execute<boolean>(session, played)) return true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  };
  try {
    assert.equal(await plays("keyed.mov"), true);
    assert.equal(await plays("keyless.mov"), false);
  } finally {
    server.close();
  }
});
