import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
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
// supported one (#881), on Linux every web process loads the media guard and
// a document's local audio plays through it, a sandboxed plugin's worker
// starts in its frame, which the navigation guard and the page's policy both
// have to let load, and an export carries local files the page's policy lets
// it show but not fetch.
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
function launchAgain(command: string, args: string[], seconds = 10): Promise<number | null> {
  const second = spawn(command, args, { stdio: "ignore", env: appEnv() });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      second.kill();
      reject(new Error(`second instance did not exit within ${seconds}s`));
    }, seconds * 1000);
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

test("the title bar carries the window's buttons and the app menu", { skip }, async () => {
  // Until the window is revealed the page has no size to lay anything out in.
  await waitFor("the window to be revealed", () =>
    execute<boolean>(session, "return innerWidth > 0"),
  );
  const row = await execute<{ buttons: number; trailing: boolean }>(
    session,
    `const controls = document.querySelector(".window-controls");
     return {
       buttons: controls.querySelectorAll("button").length,
       trailing: Math.abs(controls.getBoundingClientRect().right - innerWidth) < 1,
     };`,
  );
  assert.deepEqual(row, { buttons: 3, trailing: true });

  // A document can carry a fixed position of its own, and must not cover them.
  await waitFor("the close button to stay above the document", () =>
    execute<boolean>(
      session,
      `const cover = document.createElement("div");
       cover.style.cssText = "position: fixed; inset: 0; z-index: 9999";
       document.querySelector("[data-scroll-container]").append(cover);
       const close = document.querySelector(".window-controls [data-close]");
       const { left, top } = close.getBoundingClientRect();
       const hit = document.elementFromPoint(left + 20, top + 20);
       cover.remove();
       return close.contains(hit);`,
    ),
  );

  // Its panel is laid out by stylesheets and inline styles the production CSP
  // has to let through. The resize event of the reveal can come late, and
  // closes a menu this opened before it, so open it until it stays.
  await waitFor("the app menu to open under its button", () =>
    execute<boolean>(
      session,
      `const button = document.querySelector('button[aria-label="Glyph menu"]');
       const menu = document.querySelector("[role=menu]");
       if (!menu) {
         button.click();
         return false;
       }
       return menu.querySelectorAll("[role=menuitem]").length === 5 &&
         menu.getBoundingClientRect().top >= button.getBoundingClientRect().bottom;`,
    ),
  );
  await execute(
    session,
    "document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))",
  );
  await waitFor("the app menu to close", () =>
    execute<boolean>(session, "return document.querySelector('[role=menu]') === null"),
  );
});

test("edit mode shows the document in the editor", { skip }, async () => {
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
  // Bound against the configured window height (tauri.conf.json, 720): a healthy
  // build puts the editor right under the header, while the broken build
  // measured ~6400.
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
  // node --test resolves no @/ alias, so the app's modules are found by path,
  // each written out in full for scripts/corrections.test.mjs to load.
  const { buildSandboxFrame, spawnInFrame } = (await import(
    new URL("../../lib/plugins/sandbox/frame.ts", import.meta.url).href
  )) as typeof import("@/lib/plugins/sandbox/frame");
  const { buildWorkerBootstrap } = (await import(
    new URL("../../lib/plugins/sandbox/bootstrap.ts", import.meta.url).href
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

test("an export carries the document's local image and audio, not their paths", {
  skip,
}, async () => {
  const dir = mkdtempSync(path.join(appProfile(), "export-"));
  for (const name of ["demo-poster.png", "tone.mp3"]) {
    const sample = fileURLToPath(new URL(`../../../samples/assets/${name}`, import.meta.url));
    copyFileSync(sample, path.join(dir, name));
  }
  const note = path.join(dir, "note.md");
  writeFileSync(note, '![A picture](demo-poster.png)\n\n<audio src="tone.mp3"></audio>\n');
  const exported = async (format: string) => {
    const out = path.join(dir, `note.${format}`);
    const args = ["export", note, "--format", format, "--out", out];
    assert.equal(await launchAgain(resolveBinary(), args, 60), 0);
    return readFileSync(out, "latin1");
  };

  const page = await exported("html");
  assert.match(page, /<img[^>]* src="data:image\/png;base64,/);
  assert.ok(!page.includes(path.basename(dir)), "the page names the exporter's folder");
  // A zip keeps the names of its entries uncompressed.
  assert.ok((await exported("epub")).includes("media/0-tone.mp3"), "the EPUB holds no audio");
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

  const audio = "document.querySelector('.markdown-body audio')";
  const state = () =>
    execute<{ time: number; seeking: boolean; duration: number; error: string | null }>(
      session,
      `const a = ${audio}; return { time: a.currentTime, seeking: a.seeking, duration: a.duration, error: a.error && a.error.message };`,
    );
  await execute(session, `const a = ${audio}; a.muted = true; a.play().catch(() => {});`);
  const playing = await waitFor("the audio to play", async () => {
    const now = await state();
    return (now.time > 0 || now.error !== null) && now;
  });
  assert.ok(playing);
  assert.equal(playing.error, null);
  assert.equal(Math.round(playing.duration), 30);
  for (const target of [20, 5]) {
    await execute(session, `${audio}.currentTime = ${target};`);
    await waitFor(`playback to go on from ${target} s`, async () => {
      const now = await state();
      return !now.seeking && now.time > target && now.time < target + 10;
    });
  }

  // The same file without the key, which is all a remote file's redirect can name.
  await execute(
    session,
    `const a = (window.__mediaSmoke = new Audio(${audio}.src.split("?")[0])); a.muted = true; a.play().catch(() => {});`,
  );
  await waitFor("the URL without the key to be refused", () =>
    execute<boolean>(session, "return window.__mediaSmoke.error !== null"),
  );
});
