---
name: run-glyph
description: Launch and drive the built Glyph app on Linux, hidden under xvfb, to use a change the way a user does (open files, click, type, press keys, read the screen, screenshot). Use to run Glyph, or to prove a change works in the real app.
---

# Run Glyph

The verified path from a cold Ubuntu 24.04 container: about 2 minutes of apt, a 3.5 minute debug build, then each action takes a second. Follow it as written. Rule 2 of `.claude/rules/verification.md` says when this is required.

## Set up once per machine

```bash
sudo apt-get update
sudo apt-get install -y --no-install-recommends libwebkit2gtk-4.1-dev libgstreamer1.0-dev libappindicator3-dev librsvg2-dev patchelf webkit2gtk-driver xvfb dbus gstreamer1.0-plugins-base gstreamer1.0-plugins-good
cargo install tauri-driver --version 2.0.6 --locked
pnpm install --frozen-lockfile
```

The packages are `.github/actions/linux-deps` plus the WebDriver ones from `.github/actions/app-smoke`, and the `tauri-driver` version is app-smoke's; when either changes, change this list with it. Drop `sudo` when running as root.

## Build after every change under test

```bash
pnpm tauri build --debug --no-bundle
```

The driver runs a built binary, not the dev server: the newer of `src-tauri/target/release/glyph` and `src-tauri/target/debug/glyph`, or `GLYPH_BIN`. Build it with `pnpm tauri build`: a debug binary from `cargo build` or `pnpm tauri dev` loads its frontend from the dev server, which is not running, and shows a blank window. It warns when the source is newer than the binary; rebuild then, or the proof is about old code. Build release (`pnpm tauri build --no-bundle`) only to use single-instance behavior, a second launch handing its files to the running window, which is release-only.

## Drive

```bash
node src/test/app/drive.ts start "$scratch/note.md"
node src/test/app/drive.ts click 'button[aria-label="Edit mode"]'
node src/test/app/drive.ts type '.cm-content' 'A line a user typed'
node src/test/app/drive.ts keys Control+End
node src/test/app/drive.ts text '.status-bar'
node src/test/app/drive.ts shot "$scratch/after-edit.png"
node src/test/app/drive.ts stop
```

`node src/test/app/drive.ts` alone lists every command. Each `start` gets a throwaway profile (English, first-run banners answered, update check off, no session or recent files), which `stop` deletes, a hidden X display, and a 1280x800 window; it never touches the real Glyph profile or the user's screen, under a Wayland desktop too.

- **Act as the user acts.** Find controls by what a user sees: a button's `aria-label`, visible text, the keys they press. `eval` is for reading state back; a `.click()` from script skips the hit-testing and focus a real click goes through, so it proves less.
- **Look at every screenshot.** A blank or half-drawn frame is a failed launch, not a pass.
- **Work on copies.** Auto Save is on (2 seconds), so typing into `samples/` changes the repo. Copy the document to a scratch folder first, and read the file back from disk to prove a save.
- **Keys go to the focused element.** Control+k opens the palette from the document view but not from inside the editor, which keeps it. When a shortcut does nothing, use the button a user would click (`button[aria-label="Command palette"]`).
- **Out of reach:** native menus, OS dialogs (Open, Save As) and window chrome. They go on the proof's Not reached line; launching the app on the user's desktop to check them needs their permission.
- **Logs:** the driver and the app write to `glyph-drive.log` in a private `glyph-drive-<uid>` folder in the OS temp folder. `stop` ends the session you started, and clears what an interrupted `start` left, which otherwise says "already running"; it refuses a running session another checkout started, since its agent may still be using it, and every other command refuses that session too. `start` refuses while anything else listens on port 4444, such as `pnpm test:app`.
- **Linux only.** macOS has no WebKit WebDriver, and on Windows the window would open on the desktop, so the driver refuses both.

## Make a check permanent

A real-use check worth repeating on every PR becomes an assertion in `src/test/app/smoke.spec.ts`, which CI runs against the release build (`pnpm test:app`). Keep that suite a handful of assertions, as `.claude/rules/tests.md` says.
