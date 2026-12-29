# Contributing to Glyph

Thanks for your interest in contributing!

## Development Setup

```bash
# Prerequisites: Node.js (see .nvmrc), pnpm, rustup (src-tauri/rust-toolchain.toml picks the Rust version), plus platform deps (below)
git clone https://github.com/hamidfzm/glyph.git
cd glyph
nvm use          # or fnm use (reads .nvmrc)
pnpm install     # also installs the Husky git hooks via `prepare`
pnpm tauri dev
```

### Platform prerequisites

Glyph is built on [Tauri v2](https://v2.tauri.app/), which needs a system toolchain in addition to Node.js, pnpm, and Rust. See [Tauri's prerequisites page](https://v2.tauri.app/start/prerequisites/) for the canonical list. Quick reference per OS:

**Windows** (via [Chocolatey](https://chocolatey.org/install), run PowerShell as Administrator):

```powershell
choco install -y visualstudio2022buildtools visualstudio2022-workload-vctools rustup.install nvm pnpm
# WebView2 ships with Windows 10 1803+ and Windows 11. If missing:
choco install -y webview2-runtime
```

After `rustup.install`, open a new shell and run `rustup default stable-msvc`. Then `nvm install` (reads `.nvmrc`) and `pnpm install`.

> **Important:** Use the `stable-msvc` Rust toolchain, not `stable-gnu`. If MSYS2 is on your PATH (or rustup picked the GNU host during install), builds fail with errors like `C:\msys64\usr\bin\dlltool.exe ... Permission denied` when compiling `getrandom`, `parking_lot_core`, or `windows-sys`, especially if your user folder contains a space (e.g. `C:\Users\Jane Doe\...`), because MinGW's `dlltool` does not handle spaces in paths. Run `rustup show` to confirm the default host is `x86_64-pc-windows-msvc`. To switch:
>
> ```powershell
> rustup toolchain install stable-msvc
> rustup default stable-msvc
> rustup set default-host x86_64-pc-windows-msvc
> cd src-tauri; cargo clean   # remove gnu-built artifacts before rebuilding
> ```

**macOS**:

```bash
xcode-select --install                          # Command Line Tools
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
brew install node pnpm                          # or use nvm/fnm for Node
```

**Linux, Debian / Ubuntu**:

```bash
sudo apt update
sudo apt install -y libwebkit2gtk-4.1-dev libgstreamer1.0-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
# Install Node via nvm/fnm (reads .nvmrc), then `npm i -g pnpm`
```

**Linux, Fedora**:

```bash
sudo dnf install -y webkit2gtk4.1-devel gstreamer1-devel openssl-devel curl wget file \
  libappindicator-gtk3-devel librsvg2-devel libxdo-devel gcc gcc-c++ make
```

**Linux, Arch**:

```bash
sudo pacman -S --needed webkit2gtk-4.1 gstreamer base-devel curl wget file openssl \
  appmenu-gtk-module libappindicator-gtk3 librsvg xdotool
```

### Git hooks

`pnpm install` registers a Husky pre-commit hook that runs the gates CI runs, plus a rustfmt check CI does not run, so a green commit is a green PR build:

1. **lint-staged**: Biome formats and lints staged `src/**/*.{ts,tsx,js,jsx,css}` files (auto-fixes and re-stages); `cargo fmt --check` runs once if any `src-tauri/**/*.rs` is staged.
2. `pnpm typecheck`
3. `pnpm test --run`
4. `cargo test --workspace --lib` (in `src-tauri/`)
5. `cargo clippy --workspace --all-targets -- -D warnings` (in `src-tauri/`)

Budget roughly 1–2 minutes on a clean working tree. The fast lint-staged step gates the slow tests so a formatter miss fails in seconds.

To bypass in a genuine emergency: `git commit --no-verify`. Don't make a habit of it. CI runs the same gates, rustfmt aside, and will reject the PR.

The commit-msg and pre-push hooks also reject AI attribution (see [Conventions](#conventions)), and the pre-push hook enforces the branch naming convention.

## Development Commands

```bash
pnpm install                    # Install frontend dependencies
pnpm tauri dev                  # Run in development (starts Vite + Cargo)
pnpm tauri dev -- -- /path.md   # Dev mode with a file argument
pnpm tauri build                # Production build
pnpm typecheck                  # TypeScript type checking
pnpm lint                       # Lint TypeScript with Biome
pnpm format:check               # Check formatting with Biome
pnpm format                     # Auto-format with Biome
pnpm check                      # Biome lint + format + organize imports
pnpm check:fix                  # Auto-fix all Biome issues
pnpm test                       # Run frontend tests (Vitest)
pnpm test:watch                 # Run frontend tests in watch mode
pnpm test:coverage              # Run frontend tests with coverage
pnpm test:e2e                   # Engine smoke tests (Playwright; run `pnpm exec playwright install webkit chromium` once first, and `pnpm build:web`)
pnpm test:app                   # Built-app smoke: drives the real binary over WebDriver (setup below)
pnpm size:check                 # Bundle budget gate against dist/ (see docs/bundle-budgets.md)
pnpm build:preview-handler      # Windows Explorer preview handler: page + DLL into dist-preview/
pnpm build:quicklook            # macOS Quick Look extension: page + appex into dist-quicklook/
pnpm build:web                  # Web viewer: the preview page for browsers into dist-web/
cd src-tauri && cargo check     # Rust type checking
cd src-tauri && cargo clippy    # Rust linting
cd src-tauri && cargo test      # Rust tests
```

### Built-app smoke test (`pnpm test:app`)

Launches the built binary over WebDriver (`tauri-driver`) and asserts every
supported document named on the command line opens, the editor is laid out and
holds the document under the production CSP, and a second launch reuses the
running window for every file it names, including one launched beside a file
name that is not valid Unicode (Linux only). This is the only test that
exercises a real process launch and the production configuration; unit tests
cannot.
Supported on Linux and Windows; macOS has no WebKit WebDriver and is skipped.

One-time setup:

```bash
cargo install tauri-driver --version 2.0.6 --locked # all platforms; the version .github/actions/app-smoke pins
sudo apt install webkit2gtk-driver xvfb             # Linux (WebKitWebDriver; xvfb only for headless runs)
# Windows: put an msedgedriver.exe matching your installed WebView2 on PATH
```

Then build a release binary and run the smoke (quit any running Glyph first:
the single-instance plugin would hand the launch to that window and the
WebDriver session would never start):

```bash
pnpm tauri build --no-bundle                        # release binary; --debug omits the single-instance plugin
pnpm test:app                                       # headless Linux: xvfb-run --auto-servernum dbus-run-session -- pnpm test:app
```

The binary is found at `src-tauri/target/release/glyph` (`glyph.exe` on
Windows); set `GLYPH_BIN` to point at another path. On Linux the suite runs
the app against a throwaway profile (temp `XDG_*` dirs) so it never touches
your real settings or session; Windows resolves its profile through
known-folder APIs, which env vars cannot redirect. CI runs this on Linux from
the Build workflow: it flags (non-blocking) on PRs and hard-fails on pushes to
`main` and at release, where a failure blocks channel publishing (see
`.github/actions/app-smoke`).

### Windows Explorer preview handler

`src-tauri/crates/preview-handler/` is a Windows-only cdylib: a COM in-proc
server (`IPreviewHandler`) that Explorer loads into its `prevhost.exe`
surrogate to render the selected markdown file. It hosts WebView2 on the
standalone page in `src/preview/`, which reuses the site export's renderer so
the pane matches the app. `pnpm build:preview-handler` builds both into
`dist-preview/`; the MSI installs them under `preview/` and registers the
handler through `src-tauri/windows/preview-handler.wxs`.

To try it without building an installer:

```bash
pnpm build:preview-handler
powershell -File scripts/dev-preview-handler.ps1              # register (HKCU)
powershell -File scripts/dev-preview-handler.ps1 -Unregister  # restore
```

**Sign out and back in after registering.** COM's surrogate launcher caches
per-user class registrations, so a CLSID written into HKCU mid-session
activates in process but not in `prevhost.exe`: activation fails with
`0x80040154` and the pane shows "This file can't be previewed". The MSI's HKLM
keys take effect immediately, so this affects only the dev loop. The script
also saves and restores any handler already registered for those extensions,
which is how it coexists with PowerToys.

`cargo run -p glyph-preview-handler --example host -- <file.md>` hosts the
built DLL in a plain window, which is the quickest way to see a render without
Explorer; `--surrogate` activates the registered CLSID out of process instead,
which is what reproduces Explorer's path.

### macOS Quick Look extension

`src-tauri/macos/quicklook/` is a small Swift Quick Look preview extension (`QLPreviewingController`) that renders the markdown file under Space in Finder. It hosts a `WKWebView` on the same standalone page in `src/preview/` as the Windows handler, served from the extension's resources on a `glyph-preview://` scheme. `pnpm build:quicklook` compiles it with plain `swiftc` (no Xcode project) for arm64 and x86_64 and ad-hoc signs it into `dist-quicklook/GlyphQuickLook.appex`; `tauri.macos.conf.json` runs that before every macOS build and embeds the result in `Glyph.app/Contents/PlugIns`. No Apple Developer account is involved: the app and the extension are ad-hoc signed, and macOS loads the extension once the app's quarantine is cleared (the Homebrew cask does this; a DMG install does it when the user allows the app through Open Anyway in System Settings, Privacy & Security).

`src-tauri/Info.plist` declares `com.hamidfzm.glyph.markdown` for the markdown extensions macOS does not already type as markdown; `scripts/quicklook-types.test.mjs` keeps it in step with `tauri.conf.json`.

To try it:

```bash
scripts/dev-quicklook.sh            # build, install to ~/Applications, register
qlmanage -p samples/README.md       # or press Space on a markdown file in Finder
scripts/dev-quicklook.sh --remove   # unregister and delete the test install
```

While it is registered, the test install previews every markdown file you press Space on, not only the repo's. Relative images beside a file in Desktop, Documents or Downloads trigger macOS's one-time folder access prompt for Glyph; that is expected (see the threat model). `pnpm build:quicklook --check` compiles and runs `SelfCheck.swift`, which covers the file reader and the scheme handler's path checks without Quick Look.

### Web viewer

`src/web/` runs the same standalone page in an ordinary browser: a document
comes from a picked or dropped file, or from the URL fragment (`#v1.` and the
document, deflate-compressed and base64url-encoded), and its relative images
from a folder the reader picks. `pnpm build:web` builds it
into `dist-web/`. The [glyph-md/view](https://github.com/glyph-md/view) repo
deploys it to GitHub Pages: the highest release's `dispatch-satellites` job
starts that repo's workflow, which builds this repo at the release tag. The
page's meta CSP is its only network control, so `src/test/e2e/webViewer.spec.ts`
opens hostile documents in the built page under WebKit (build it first).

To try it, build and serve `dist-web/`:

```bash
pnpm build:web
pnpm exec vite preview --config vite.web.config.ts
```

### Plugin API contract

The **Plugin contract** CI job checks the host's plugin API against the
ecosystem repos: `glyph-md/plugin-template`'s `types/glyph.d.ts` must declare
the same `ctx` surface as `src/lib/plugins/types.ts`, the built template must
load through the real loader, and `glyph-md/plugins`' `index.schema.json` and
`index.json` must match what the marketplace parser reads. A plugin API change
therefore lands in the template and plugins repos first. To run it locally,
put the two repos in `.ecosystem/` (a clone, or a symlink/junction to your
`../glyph-md/` working copies to test unpushed edits):

```bash
git clone https://github.com/glyph-md/plugin-template .ecosystem/plugin-template
git clone https://github.com/glyph-md/plugins .ecosystem/plugins
(cd .ecosystem/plugin-template && npm install --ignore-scripts && npm run build)
pnpm exec tsc -p scripts/plugin-contract
GLYPH_PLUGIN_CONTRACT=1 pnpm exec vitest run src/lib/plugins/ecosystemContract.test.ts
```

### Mobile: Android and iOS (experimental)

Glyph also builds as an Android and iOS app (see issue #79; single-file
viewing only, desktop features like folder workspaces, sync, and printing are
gated off).

**Android** prerequisites: JDK 17+, the Android SDK with NDK (set
`ANDROID_HOME`, `NDK_HOME`, and `JAVA_HOME`), and the Rust targets:

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
```

```bash
pnpm tauri android dev                          # Run on a connected device/emulator
pnpm tauri android build --debug --apk          # Unsigned debug APK
cd src-tauri && cargo check --target aarch64-linux-android --lib   # Fast compile check
```

**iOS** requires a Mac with Xcode (including the iOS Simulator runtime) and
CocoaPods (`brew install cocoapods`), plus the Rust targets:

```bash
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
```

```bash
pnpm tauri ios dev "iPhone 17"                  # Run in the named Simulator
pnpm tauri ios build                            # Release build (needs signing for devices)
cd src-tauri && cargo check --target aarch64-apple-ios --lib       # Fast compile check
```

Running on a physical device needs an Apple Developer team id, set via the
`TAURI_APPLE_DEVELOPMENT_TEAM` env var (don't commit it); the Simulator needs
no signing.

The mobile projects under `src-tauri/gen/android/` and `src-tauri/gen/apple/`
are generated by `pnpm tauri android init` / `pnpm tauri ios init` and
committed; regenerate them only when the Tauri CLI requires it.

## Conventions

- **Commits**: [Conventional commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`)
- **Breaking changes**: mark the commit `feat(scope)!:` **and** label the PR `breaking`. The `!` on its own changes nothing in the release notes: GitHub groups them by label, and `.github/release.yml` keys the "💥 Breaking Changes" section off that label. A PR carrying both `breaking` and `enhancement` appears only under Breaking Changes, because the first matching category wins.
- **No co-authored-by** lines in commits, and no other AI attribution (`Generated with ...`, or an agent as a commit's author or committer) in commits or PR descriptions. `scripts/check-ai-attribution.sh` rejects all of them from the commit-msg and pre-push hooks, and CI runs it over a PR's commits, title and description, so a commit made without the hooks is still caught. An agent author matters as much as a trailer: GitHub's squash merge turns a branch commit's author into a co-author trailer on `main`.
- **Package manager**: pnpm only (not npm/yarn)
- **Linting (TS)**: Biome (configured in `biome.json`); run `pnpm lint`
- **Linting (Rust)**: Clippy; run `cargo clippy` in `src-tauri/`
- **Formatting**: Biome for TypeScript, rustfmt for Rust
- **Testing (TS)**: Vitest + Testing Library; test files colocated as `*.test.{ts,tsx}`
- **Testing (Rust)**: `#[cfg(test)]` modules in source files
- **Tauri commands**: give `invoke` its command name as a string literal, or as a value typed as a union of literals. `scripts/tauri-commands.test.mjs` fails on a name it cannot read that way, on a name `generate_handler!` in `src-tauri/src/lib.rs` does not register, and on a registered command that no `invoke` call can name.
- **Imports**: Named exports, no default exports
- **Issue titles**: imperative mood (e.g. "Add search within document", not "Search feature" or "feat: search"). Always tag with `enhancement`/`bug` + a `priority: *` label + a category label (`markdown`/`ui`/`navigation`) where it fits. Add new issues to the **Glyph Roadmap** project board with status **Todo**.

## Translations

The UI is localized with [react-i18next](https://react.i18next.com/). Translations live **in this repo** under `src/locales/<code>/`, one JSON file per namespace (`common`, `settings`, ...). English (`src/locales/en/`) is the source of truth and the runtime fallback for any missing key.

**Adding a UI string:**
1. Add the key to the relevant `src/locales/en/<namespace>.json`.
2. Reference it with `useTranslation("<namespace>")` → `t("my.key")`, or `<Trans>` when the copy contains inline markup (see `UpdateBanner.tsx`).
3. Add the same key to the other locale files (or leave them to translators; the English fallback keeps the UI working meanwhile).

**Translating into a new language:**
1. Create `src/locales/<code>/` (a BCP-47 tag, e.g. `fr`, `pt-BR`, `zh-Hans`) and copy the `en` JSON files into it, translating the values.
2. Add a `{ code, name, nativeName, dir }` entry to `LOCALES` in `src/lib/locales.ts`.
3. Run `pnpm typecheck && pnpm test`. The language then appears in Settings → Appearance.

No `i18n.ts` edit is needed: every non-`en` locale is **lazy-loaded** and code-split (an `import.meta.glob` discovers `src/locales/*/*.json` automatically), so its JSON is fetched only when a user selects it and never weighs down the main bundle. English is bundled inline as the synchronous fallback, except its settings text, which loads right after the first screen.

Right-to-left locales (Arabic, Hebrew, Persian) are supported: set `dir: "rtl"` in the `src/lib/locales.ts` entry and the layout mirrors automatically. The UI uses CSS logical properties (`margin-inline-*`, `inset-inline-*`, `text-start/end`, Tailwind `ms-/me-/ps-/pe-/start-/end-`) rather than physical `left`/`right`, so prefer those in new styles. Spatial surfaces that are coordinate-based (the canvas board, the graph) deliberately stay physical and do not mirror.

**Plugins** can ship their own translations at runtime via `registerTranslations(lng, ns, resources)` from `src/lib/i18n.ts`, which deep-merges a bundle into a locale/namespace (the extension point for the plugin system, #255).

## Workflow

1. Check the [GitHub Issues](https://github.com/hamidfzm/glyph/issues) for open tasks
2. Create a branch from `main` (e.g. `feat/search`, `fix/link-opening`)
3. Make your changes following the conventions above
4. Commit: the pre-commit hook runs the gates on every commit (see [Git hooks](#git-hooks))
5. Open a pull request referencing the issue (e.g. `Closes #7`)

### Pull Requests

- Use the [PR template](.github/PULL_REQUEST_TEMPLATE.md) and fill in all sections
- **Link to the issue**: include `Closes #N` in the PR body so the issue auto-closes on merge
- Keep PRs focused: one feature or fix per PR
- Include tests for new functionality
- **Prove what the PR claims** in its Verification section: the risk tier `node scripts/risk-tier.mjs` prints, and from T1 up each claim with the test that asserts it or what using it in the app showed. The `Smoke / Proof` check reads it as it runs, so after editing the description re-run that check; [.claude/rules/verification.md](.claude/rules/verification.md) has the tiers and the format
- **Show what people will see**: a change people can see carries before and after screenshots in the Screenshots section, as [.claude/rules/screenshots.md](.claude/rules/screenshots.md) says
- Ensure CI passes on all 3 platforms (macOS, Windows, Linux)
- Use conventional commit style for the PR title (e.g. `feat: add search`)

### Branch Protection

- `main` requires CI to pass on all 3 platforms before merge
- Strict status checks: branch must be up to date with `main`
- Linear history enforced (rebase/squash only, no merge commits)
- No force pushes or branch deletion on `main`

### Pinned GitHub Actions

Every third-party `uses:` in `.github/workflows/` and `.github/actions/` is pinned to a full 40-character commit SHA with the human-readable version in a trailing comment:

```yaml
- uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
```

A version tag is mutable: whoever controls the action's repo can repoint `v6` at new code, and a compromised publishing account then runs that code with our release secrets. A SHA cannot be repointed.

Rules:

- **Never add a `uses:` on a tag or branch.** Resolve it first: `gh api repos/<owner>/<repo>/commits/<tag> --jq .sha`. Pin the SHA of a published release, not of a moving branch head, so the comment names a real version.
- **Keep the `# vX.Y.Z` comment accurate.** Dependabot parses it to know the current version, and it is the only readable signal of what a SHA is.
- **Local composite actions** (`./.github/actions/…`) are referenced by path and are not pinned; they live in this repo and are reviewed with the rest of the diff.
- **Every checkout drops the token** (`persist-credentials: false`). The jobs build the whole npm and cargo dependency tree, whose lifecycle and build scripts would otherwise find a push credential in `.git/config`. A step that pushes gets its token through `env`.
- **A reusable workflow is handed the secrets it names, never `secrets: inherit`.** `ci.yml` runs on every pull request, and a pull request from a branch of this repo runs the workflow files it edits, so an inherited secret set would let one read the release tokens without merging. The called workflow declares what it takes under `on.workflow_call.secrets`, and the caller passes exactly that.
- **Updates come through Dependabot**, weekly, under `chore(ci)`. Dependabot rewrites the SHA and the comment together. Review the upstream diff between the old and new tag (`https://github.com/<owner>/<repo>/compare/<old>...<new>`) before merging, especially for actions used by `release.yml`, which holds publishing secrets.
- **Some actions need the tool name spelled out.** `taiki-e/install-action` is normally used as `@cargo-llvm-cov`, where the tag name selects the tool; pinned by SHA that shorthand is gone, so pass `with: { tool: … }` explicitly.
- **The Rust toolchain is pinned too**, in `src-tauri/rust-toolchain.toml`, which rustup follows on its own; every `dtolnay/rust-toolchain` step passes the same version through `toolchain:` so a runner installs it once, with its targets. Dependabot does not bump it: raise `channel` and every `toolchain:` input under `.github` in one commit.

Workflow permissions follow the same minimum-blast-radius rule: each workflow declares `permissions: contents: read` (or `{}`) at the top, and only the individual jobs that need to write declare the extra scope.

### Project Board

- **GitHub Project**: "Glyph Roadmap" (kanban board linked to this repo)
- Move issues to **In Progress** when starting work
- After merge, issues move to **Done** automatically via linked issue resolution
- New feature ideas: create a GitHub issue and add to the board as **Todo**

## Releases

Run the **Create Release** workflow from GitHub Actions (`create-release.yml`) with the desired version number (e.g. `0.5.0`). It will:

1. Bump version in `package.json` and `src-tauri/Cargo.toml`
2. Update `Cargo.lock`
3. Commit and push to `main`
4. Create and push the `vX.Y.Z` tag, which triggers `release.yml`

The release workflow builds all platforms and publishes to Homebrew, Chocolatey, Scoop, winget, AUR, PPA, the Debian apt repo, Snap, the Fedora/RHEL dnf repo, Flathub, and Docker (GHCR).

Do **not** create releases manually with `gh release create` or push tags by hand. Use the workflow. The one exception is a prerelease tag that rehearses a change to `release.yml` (below).

**A release with a Breaking Changes section needs an upgrade note written by hand.** The generated bullet is only the PR title, which tells nobody what to change. Prepend a short before/after block to the published notes with `gh release edit vX.Y.Z --notes-file <file>`; [v0.23.0](https://github.com/hamidfzm/glyph/releases/tag/v0.23.0) is the worked example.

**Wait for CI to pass on `main` before triggering Create Release.** The release workflow assumes the latest commit is green; running it on a red `main` produces broken artifacts that get published to every package manager simultaneously. Check the CI badge or `gh run list --branch main --limit 1` first.

**A failed offline MSI build holds back every channel.** The Windows leg of `release.yml` also builds `Glyph_*_x64_en-US_offline.msi`, which downloads Microsoft's WebView2 installer and refuses it unless Microsoft signed it. If that step fails, re-run the job to retry the download. If it keeps failing (the download moved, or the signature check rejected the file), it takes a fix and a new release, because a tag cannot be changed. Pushes to `main` run the same build, so a red `main` usually shows this first.

### Rehearsing a release workflow change

`release.yml` runs only on a tag, so a change to it is untested until a release unless it is rehearsed first. A tag with a prerelease part (a `-` after the version, as in `v0.30.0-rc.1`) builds every platform into a GitHub prerelease and publishes nowhere else: the `channels` job skips, and every package channel, the container image and the satellite dispatch skip with it. The build gets no Sentry token, the release opens no Announcements discussion and never takes the "latest" pointer (so the smoke test and Ecosystem Health ignore it), and a later release's changelog skips prerelease tags. The prerelease is still public, and anyone watching the repository's releases is notified.

Tag the pull request's head commit, so the run uses the branch's own `release.yml`, and number each rehearsal (`-rc.1`, `-rc.2`). The skip lives in that file too, so first check the branch's `release.yml` has the `channels` job (merge `main` if not): a branch without it publishes the rc everywhere.

```bash
git tag v0.30.0-rc.1 <head-sha>
git push origin v0.30.0-rc.1
```

The bundles carry the version in the branch's `package.json`, not the tag's. Once the run is checked, delete the prerelease and its tag:

```bash
gh release delete v0.30.0-rc.1 --cleanup-tag --yes
```

### Satellite releases

For the highest release, the `dispatch-satellites` job starts a workflow in each satellite that follows releases: [glyph-md/view](https://github.com/glyph-md/view) deploys the web viewer, and [glyph-md/export-website-action](https://github.com/glyph-md/export-website-action) smoke-tests the action against the release, pins it as the action's default `version`, and publishes an action release of the same name. That release is created with `RELEASE_TOKEN` from the satellite's `release` environment, a token of the account that published the action to the Marketplace, because GitHub does not list a release made with `GITHUB_TOKEN`. It is not on the Marketplace yet, though: GitHub has no API for the Marketplace checkbox, so the publisher opens the release's edit page (the Release run's summary links it) and clicks **Update release**. The "Publish this Action to the GitHub Marketplace" box already shows ticked there; leave it ticked, and confirm access when GitHub asks. When the action's smoke test fails, it stays on the previous release; fix it and run its Release workflow by hand with the tag.

### Post-release smoke test

The **Release Smoke Test** workflow (`release-smoke-test.yml`) installs Glyph from every package channel (Homebrew cask and formula, Scoop, Chocolatey, winget, apt, PPA, dnf, Snap, AUR) on a matching runner, asserts the installed version matches the release, and on Linux verifies the app launches. It runs automatically once per release, 2 to 3 days after publish (slow channels like Chocolatey moderation and the PPA build queue need the head start), and can be dispatched manually anytime with an optional tag input. Channels that do not serve the version yet report **pending**; the run summary shows a per-channel verified/pending/failed table. Pending is informational for the first two days after publish, and stays informational indefinitely for the channels gated on third-party review (Chocolatey moderation, winget-pkgs PRs). A channel we publish to ourselves that is still pending after two days fails the run, because by then publishing is broken rather than slow.

### Ecosystem health check

The **Ecosystem Health** workflow (`ecosystem-health.yml`) runs weekly and probes the endpoints a release publishes to without installing anything: the apt and dnf repos (metadata reachable, signed by the release key, advertising the latest release), the website and its locale pages, the web viewer (reachable and serving its Content-Security-Policy), and the plugin marketplace index (valid against its schema, every package downloadable and matching its checksum). A failed run emails the maintainer. It can be dispatched manually, and runs on PRs that edit it. Locally, with `curl`, `gpg`, `jq`, `python3`, and [`check-jsonschema`](https://pypi.org/project/check-jsonschema/) on PATH:

```bash
bash scripts/ecosystem-health-check.sh 0.21.0   # the latest released version
```

## Reporting Issues

- **Bugs**: Use the [bug report template](.github/ISSUE_TEMPLATE/bug_report.yml)
- **Features**: Use the [feature request template](.github/ISSUE_TEMPLATE/feature_request.yml)
- **Security**: See [SECURITY.md](SECURITY.md); do **not** open public issues for vulnerabilities

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
