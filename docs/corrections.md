# Corrections Ledger

Every correction that could recur becomes a check that fails on the mistake ([verification rule 5](../.claude/rules/verification.md)). One row per correction: what was corrected, and the check that now catches it, as a backticked path plus, when the file holds several checks, the quoted name or text that identifies this one. `scripts/corrections.test.mjs` fails when a row points at a check that no longer exists. The codify skill (`.claude/skills/codify/SKILL.md`) adds rows; newest last.

| Correction | Check |
| --- | --- |
| No agent co-author, "Generated with" footer, or agent identity on a commit or PR | `scripts/check-ai-attribution.sh` |
| Branches are `feat/`, `fix/`, `chore/`, `docs/` or `refactor/` | `.husky/pre-push` "violates the naming convention" |
| Imports use the `@/` alias, never `../` | `biome.json` "Use the @/ alias" |
| The app loads core plugins only through `corePlugins.ts` | `biome.json` "Core plugins load only through the dynamic imports" |
| Every third-party action is pinned to a commit SHA | `.github/workflows/ci-checks.yml` "Verify actions are pinned to commit SHAs" |
| The renderer invokes only commands the backend registers | `scripts/tauri-commands.test.mjs` "are invoked only by names the backend registers" |
| Every locale carries every English key | `src/locales/localeParity.test.ts` "mirrors every English namespace and key" |
| The Linux desktop entry takes file arguments | `scripts/desktop-entry.test.mjs` "takes file arguments" |
| The startup bundle stays within its gzip budget | `scripts/check-bundle-size.mjs` |
| Agent instructions carry no em dashes | `scripts/corrections.test.mjs` "carry no em dashes" |
| Skill, command and agent descriptions stay short: the listing is paid on every turn | `scripts/corrections.test.mjs` "short enough to pay for on every turn" |
| Agent instructions name only paths that exist (backticked repo paths and relative links) | `scripts/corrections.test.mjs` "name only paths that exist" |
| Tests sit beside their source, never in `__tests__` | `scripts/corrections.test.mjs` "never in __tests__" |
| Tests assert behavior, never a snapshot | `scripts/corrections.test.mjs` "never a snapshot" |
| Runner images are pinned, never `ubuntu-latest` | `scripts/corrections.test.mjs` "never ubuntu-latest" |
| A reusable workflow gets named secrets, never `secrets: inherit` | `scripts/corrections.test.mjs` "never all of them" |
| Every checkout sets `persist-credentials: false` | `scripts/corrections.test.mjs` "without persisting the token" |
| A PR declares a risk tier at least its diff's, and proves each claim from T1 up | `scripts/check-pr-body.mjs` "Declare the tier" |
| A PR never uses a closing word GitHub ignores (`closing #N`, `closed out #N`) | `scripts/check-pr-body.mjs` "does not close the issue on merge" |
| The release channel list names every channel the release publishes to | `scripts/corrections.test.mjs` "publish only to channels CONTRIBUTING.md names" |
| The local gates fail on Biome warnings, as CI's Lint job does | `scripts/corrections.test.mjs` "fail on Biome warnings, as CI does" |
| Markup is never stripped from text with one regex replace (incomplete multi-character sanitization) | `.github/workflows/security.yml` "codeql-action/analyze" |
| A one-way door named like a test (`nightly.test.yml`) stays T2 | `scripts/risk-tier.test.mjs` "keeps a door named like a test a door" |
| Every Rust file that defines a Tauri command is T2, whatever folder it sits in | `scripts/risk-tier.test.mjs` "finds every command in the app, whatever folder it is in" |
| A PR is judged by the base branch's proof check and tier classifier, never by copies it can edit, by a job pinned word for word but the checkout's commit, in a workflow that sets no env or run defaults for it, in a job that is read-only on its own even past a comment line, uses no action but the checkout, names no secret and runs no package tool, and whose two scripts load only Node's own modules and each other, however many imports share a line | `scripts/corrections.test.mjs` "judge a PR's proof with the base branch's scripts" |
| The proof check reads a description as GitHub shows it: a backticked `<!--` is text, an escaped pipe stays in its cell, and the tier counts only in the Verification section | `scripts/check-pr-body.test.mjs` "inside a code span as text, as GitHub shows it" |
| The repo-wide checks read folded and CRLF descriptions, every snapshot matcher, and a commented-out `persist-credentials` as missing | `scripts/corrections.test.mjs` "the detectors" |
| The driver opens Glyph on the hidden X display only, never on a Wayland desktop | `src/test/app/hiddenDisplay.test.ts` "keeps the app off a Wayland desktop" |
| Editing a test the invariants doc or the ledger cites is T1, so an old proof cannot survive a gutted assertion | `scripts/risk-tier.test.mjs` "makes a test the invariants doc or the ledger cites T1" |
| The invariants doc names every owner and evidence file by a full path the tier script can read, never a glob owner or an Owners line wrapped onto the next | `scripts/risk-tier.test.mjs` "names every owner and evidence file by a full path" |
| The proof check pairs quotes and code spans within a line, and shows a mid-line `<!--` that never closes | `scripts/check-pr-body.test.mjs` "pairs quotes and code spans within a line" |
| The driver deletes only a profile the harness made, whatever its state file names | `src/test/app/appProfile.test.ts` "accepts only a smoke profile directly in the temp folder" |
| A helper or fixture that tests share, Markdown fixtures included, is code (T1), not a test or a doc, so a gutted helper cannot keep an old proof | `scripts/risk-tier.test.mjs` "treats a helper or fixture tests share as code" |
| Every file that turns a document into HTML or sanitizes its markup (the sanitizer's chain, each react-markdown mount, the website export, the preview page, each DOMPurify call) is T2, whatever form its import or re-export takes, wrapped, spaced or holding a comment | `scripts/risk-tier.test.mjs` "makes every file that turns Markdown into HTML T2" |
| `stop` clears what an interrupted driver `start` left | `src/test/app/driveState.test.ts` "reads an empty or partial state file as what it holds" |
| The driver keeps its state and log in a folder only the user can write | `src/test/app/driveState.test.ts` "keeps its files in a folder only this user can write" |
| The test of a one-way door or an invariant owner is T1, so the door's proof cannot be gutted at T0 | `scripts/risk-tier.test.mjs` "makes the test of a one-way door or an owner T1" |
| Every invariant keeps at least one owner the tier script can read | `scripts/risk-tier.test.mjs` "reads owners from the invariants doc" |
| A proof cell that says only none, none yet, pending, no proof or a `<placeholder>`, or says not reached or to do, is refused however it is quoted, spaced or punctuated, while prose that only uses the words passes | `scripts/check-pr-body.test.mjs` "from T1 up, refuses an empty table, a half row, and an unproven claim" |
| The proof check reads the columns headed Claim (or Criterion) and Proof (or Evidence), in bold or the plural, past a `#` column, and the section headed exactly Verification at any level | `scripts/check-pr-body.test.mjs` "reads the columns headed Claim and Proof" |
| The driver's `stop` leaves a session another checkout started running | `src/test/app/driveState.test.ts` "leaves another checkout's running session alone" |
| The file that registers the Tauri commands is T2, like one that defines them | `scripts/risk-tier.test.mjs` "makes every Rust file that defines a Tauri command a door" |
| The repo-wide checks read inherited secrets in quotes and a trailing YAML comment, and a ledger anchor counts only where it runs: not in a comment, whole-line or ending the line, a skipped or failing test, or a file with a block skipped by `skip`, `todo`, `skipIf(true)` or `runIf(false)` | `scripts/corrections.test.mjs` "catch secrets inherited in quotes" |
| The driver ends its process group even after the group's leader died, and only a group running with its own profile, never a reused pid | `src/test/app/appProcesses.test.ts` "ends the driver's group after its leader died" |
| The smoke suite and the driver delete a profile only once no process runs with it, ending what still does after the wait, which also held the suite's output open | `src/test/app/appProcesses.test.ts` "removes a profile only once no process runs with it" |
| Every Rust file that calls a grants.rs function that mints a grant, or an asset scope, outside its tests is T2, even past a one-line `#[cfg(test)] mod` declaration | `scripts/risk-tier.test.mjs` "makes every Rust file that mints a grant outside its tests T2" |
| The proof check reads a tier in bold, as a list item or in lower case | `scripts/check-pr-body.test.mjs` "reads a tier declared in bold, as a list item, or in lower case" |
| The driver ends a group only the native driver is left in, and kills what ignores the terminate signal | `src/test/app/appProcesses.test.ts` "ends a group only the native driver is left in" |
| Every file that resolves a document's image or media reference, and each native host that loads, guards or blocks the requests of its page (the navigation wiring, every shipped window builder, the Windows preview pane, Quick Look), is T2 | `scripts/risk-tier.test.mjs` "makes every file that resolves a document's asset, or hosts or guards its page, T2" |
| A workflow command or skill is T1, never T0: its front matter can grant its agent tools | `scripts/risk-tier.test.mjs` "is T1 for code users reach, a deleted test, and the rubrics" |
| The Sponsor button's targets (`.github/FUNDING.yml`) are T2, like the donation addresses | `scripts/risk-tier.test.mjs` "is T2 for an invariant owner and for a one-way door below a listed folder" |
| A failed driver `start` removes the state file only while it is still its own | `src/test/app/driveState.test.ts` "removes the state file only while it is still its own" |
| The smoke suite, like the driver, refuses a port another driver holds | `src/test/app/driverHost.test.ts` "refuses a port something listens on" |
| Dropping an owner from the invariants doc is T2, since it lowers every later change to that file | `scripts/risk-tier.test.mjs` "keeps an owner the base named, after the change drops it" |
| The proof check refuses the template's placeholders and reads the claims table, not a table before it, and from T1 up asks for the Invariants, Dismissed and Not reached lines, refusing one left bold and empty, holding only a placeholder or punctuation, or saying TBD, and a proof that hides an unproven word in underscores | `scripts/check-pr-body.test.mjs` "refuses the template's placeholders, and from T1 up asks for the lines below the table" |
| The proof check reads a name such as `does_not_run_twice` as a name, not an unproven word | `scripts/check-pr-body.test.mjs` "from T1 up, refuses an empty table, a half row, and an unproven claim" |
| The proof check reads `<!-->` as a whole comment, and fences, comments and sections as GitHub does | `scripts/check-pr-body.test.mjs` "reads fences, comments and sections as GitHub does" |
| Removing a profile refuses any folder the harness did not make, so an empty or wrong path ends no process | `src/test/app/appProcesses.test.ts` "refuses to remove a folder the harness did not make" |
| The skill, CONTRIBUTING.md and CI install the same tauri-driver version | `scripts/corrections.test.mjs` "pin one tauri-driver version everywhere it is installed" |
| The ledger reads an anchor left in a multi-line block comment as gone | `scripts/corrections.test.mjs` "read an anchor inside a multi-line block comment as gone" |
| The ledger reads an anchor after a `//` with no space before it as gone | `scripts/corrections.test.mjs` "read an anchor after a // with no space before it as gone" |
| The ledger reads a concurrent, each or options-object skip as skipped | `scripts/corrections.test.mjs` "read a concurrent, each, or options-object skip as skipped" |
| The proof check reads a numeric entity, and a named one a proof uses or that renders blank, as the character GitHub shows, after finding code spans and quotes as typed | `scripts/check-pr-body.test.mjs` "reads an HTML entity as what GitHub shows, not as a word" |
| The proof check reads a banned word in a label line's code span as a name only when it is part of one, such as `src/lib/wip.ts` | `scripts/check-pr-body.test.mjs` "looks for a banned word on a label line outside its code spans" |
| The proof check reads a numbered label line as a bulleted one | `scripts/check-pr-body.test.mjs` "reads a numbered label line as a bulleted one" |
| The proof check refuses a promise such as "will be verified" or "not-yet run" as proof | `scripts/check-pr-body.test.mjs` "refuses a future or hyphenated promise as proof" |
| The proof check reads delimiter rows, label lines behind blockquote markers, proof cells of backticks, comments before code spans, quotes that never close, any padding, long headings and fence-like runs of backticks in well under a second, so the longest description GitHub accepts cannot stall it | `scripts/check-pr-body.test.mjs` "checks the longest description GitHub accepts in linear time" |
| The proof check checks what it is given when run through a symlink, instead of exiting 0 having checked nothing | `scripts/check-pr-body.test.mjs` "checks the description when run through a symlink" |
| The tier script prints the tier when run through a symlink, instead of exiting 0 having printed nothing | `scripts/risk-tier.test.mjs` "prints the tier when run through a symlink" |
| The tier audits read a Rust file's shipped code down to its test module, not to its first test-only item | `scripts/risk-tier.test.mjs` "reads a Rust file's shipped code down to its test module, past a test-only item" |
| A test that names the CSP and every rule in `.claude/rules/` are T1, and the exports that mount a document's rendered HTML are T2 | `scripts/risk-tier.test.mjs` "makes a test of the CSP and every rule file T1, and the export HTML mounts T2" |
| The tier reads a rename as a deletion and an addition, so a door moved away is still a door | `scripts/risk-tier.test.mjs` "reads a rename as a deletion and an addition, and a deleted test as T1, in a real repository" |
| Removing a profile ends only a process the harness pointed at it, never a shell that only cd'd into it | `src/test/app/appProcesses.test.ts` "is only through a variable the harness sets, never PWD or OLDPWD" |
| A stop that comes during a driver start wins, and the start ends what it launched | `src/test/app/startApp.test.ts` "gives way to a stop that comes while it starts" |
| The proof check never takes an indented code block, by tab or by spaces, as the claims table | `scripts/check-pr-body.test.mjs` "never takes an indented code block as the claims table" |
| The proof check finds a claims column headed in other words or markup after another table, but not a "Disclaimer" one | `scripts/check-pr-body.test.mjs` "takes the claims table by a column headed Claim, not one whose heading only holds the word" |
| The proof check reads every line with a label, so a later one cannot say TBD behind a filled first one | `scripts/check-pr-body.test.mjs` "reads every line with a label, not only the first" |
| The tier audit sees a page loaded through `WebviewWindow::builder` or a navigate call | `scripts/risk-tier.test.mjs` "sees a page loaded through WebviewWindow::builder or a navigate call" |
| The tier audit sees a renderer or sanitizer imported by a subpath, in any quote, behind a comment, or run in a worker | `scripts/risk-tier.test.mjs` "sees every form of importing a renderer or sanitizer, and a worker" |
| A Tauri command attribute written as a path, spaced, or under `cfg_attr` is a Tauri command | `scripts/risk-tier.test.mjs` "sees a Tauri command attribute written as a path" |
| Every driver command but `start` and `stop` refuses a session another checkout started | `src/test/app/drive.test.ts` "refuses to drive a session another checkout started" |
| The driver reads a group id of 1 or below as none, so `stop` never signals every process the user owns | `src/test/app/driveState.test.ts` "reads a driver group of 1 or below as none" |
| The proof check reads every claims table in the section, not only the first | `scripts/check-pr-body.test.mjs` "reads every claims table in the section" |
| The proof check takes the highest tier any line declares, so a quoted line cannot shadow a later one, and refuses any line declaring less than the diff | `scripts/check-pr-body.test.mjs` "takes the highest tier any line declares" |
| An editor package that keeps ids or state other packages look up (`@lezer/common`, `@codemirror/state` and the like) installs as a single copy | `scripts/lockfile-singletons.test.mjs` "as a single copy" |
| The lockfile check counts a copy from any source (registry, tarball, git, `file:`), in a CRLF checkout too | `scripts/lockfile-singletons.test.mjs` "from any source and in a CRLF checkout" |
| Linux plays no `asset://` media, whose GStreamer plugin reads files past the asset scope, and its CSP differs from the shared one in `media-src` alone | `scripts/tauri-config.test.mjs` "loads no media over the asset protocol" |
| Linux builds only the bundles Glyph publishes, so a CLI that widens `"all"` (2.13 added pacman) changes nothing | `scripts/tauri-config.test.mjs` "builds only the packages Glyph publishes" |
| A Tauri platform config names no `$schema`: an editor checks each file alone, and a platform patch has no `identifier`, which the schema requires | `scripts/tauri-config.test.mjs` "carry no $schema" |
| On Linux no web process inherits the GStreamer plugin Tauri adds: it reads any `asset://` file, and remote media reaches it past the CSP | `src-tauri/src/lib.rs` "web_processes_inherit_no_tauri_media_plugin" |
| The AppImage bundles no GStreamer, whose plugin path would carry Tauri's plugin past the startup's restore | `scripts/tauri-config.test.mjs` "bundles no GStreamer into the AppImage" |
| git in a test's temporary repository never acts on the checkout a commit hook is committing | `src/test/setup.test.ts` "leaves git no GIT_ variable" |
| Every script that guards its entry point compares the real paths of the command line's script and its own module, after checking the script exists, so run through a symlink it does its work instead of exiting 0 having done nothing; imported where the command line names no file, it throws nothing | `scripts/corrections.test.mjs` "guard their entry point by real paths" |
| A lazy chunk a budget names stays lazy: a static import that folds it into another chunk fails the size check | `scripts/check-bundle-size.mjs` "no dist/assets file matches prefix" |
| PDF export reads its bundled fonts from the app's own origin, so the CSP keeps `connect-src 'self'` | `src-tauri/src/lib.rs` "csp_keeps_every_surface_the_app_depends_on" |
