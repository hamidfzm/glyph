# Glyph

Cross-platform markdown viewer built with Tauri v2 + React 19 + TypeScript.

## Spec-Driven Workflow

Glyph features are built through a five-stage loop where **the GitHub issue body is the single source of truth** (the spec). Each stage is a Claude slash command in `.claude/commands/`:

```
/spec  →  /plan  →  /implement  →  /verify  →  /ship
 idea     issue→     spec→code      fresh-agent   PR with
 →issue   plan       + tests        proof         the proof
```

- **`/spec <idea>`**: Explore the codebase, then draft and create a structured issue (Problem, Proposed Solution, Acceptance Criteria, Scope, Implementation Tasks) using the [feature request template](.github/ISSUE_TEMPLATE/feature_request.yml). Labels it and adds it to the **Glyph Roadmap** board as **Todo**. Ambiguous scope is clarified with the user, never invented.
- **`/plan <issue-number>`**: Read the issue, explore affected code under `.claude/rules/`, write an implementation plan, post it as an issue comment, and create the branch.
- **`/implement <issue-number>`**: Build the spec task-by-task with tests, ticking off its tasks on the issue and running the gates (below).
- **`/verify <issue-number>`**: Compute the risk tier, have fresh agents review the change and prove each acceptance criterion by its tests and, when a user can reach the change, by using the built app, and post the proof on the issue.
- **`/ship <issue-number>`**: Check the proof is current, then open a PR using the [PR template](.github/PULL_REQUEST_TEMPLATE.md) with the proof and `Closes #N`.

The spec stays current throughout: tasks are ticked on the issue as they land, and acceptance criteria as `/verify` proves them, so the issue always reflects real state.

## Working with AI

- **Plan before non-trivial work.** Anything beyond a one-line change starts from a spec (`/spec`) or an existing issue, not freeform edits. The exception is a security fix, which skips the public tracker (`.claude/rules/security.md`).
- **Ask, don't guess.** When acceptance criteria or scope are ambiguous, ask the user before writing code.
- **Follow the rules in `.claude/rules/`**, which are authoritative for code organization, frontend, i18n, Rust, tests, security (grants, capabilities, telemetry), app-shell, docs, cleanup, CI hygiene, GitHub comments and PRs, the worktree workflow, sibling repos (the glyph-md org), PR screenshots, Sentry issue fixes, and verification (proof, risk tiers, independent review, real use, corrections as checks).
- **Never break the [engineering invariants](docs/engineering-invariants.md).** Stateful or security-sensitive changes name the invariants they touch and cover the adversarial scenario matrix with tests.
- **Run the gates before every PR** (the Husky pre-commit hook runs them on every commit, Biome on the staged files only, and CI on every PR):
  ```bash
  pnpm typecheck && pnpm check && pnpm test
  cd src-tauri && cargo test --workspace --lib && cargo clippy --workspace --all-targets -- -D warnings
  ```
  Fix Biome warnings by applying the suggested fix, never by suppressing.
- **Branches** are cut from `main`, each in its own git worktree under `.claude/worktrees/`. [.claude/rules/worktrees.md](.claude/rules/worktrees.md) has the allowed names, the GitHub Flow worktree workflow, and how to clean up merged worktrees (see [CONTRIBUTING.md](CONTRIBUTING.md) for the wider conventions).
- **No co-authored-by lines** in commits, and no em dashes anywhere in output. No AI attribution of any kind (`Co-Authored-By:`, `Generated with ...`, or an agent as a commit's author or committer) in a commit or PR description: `scripts/check-ai-attribution.sh` rejects it from the commit-msg and pre-push hooks and in CI, and GitHub's squash merge turns a branch commit's trailer or agent author into a co-author on `main`. Commit as the repo's configured user, never an agent identity.

### Agents

Delegate to the project agents in `.claude/agents/` rather than doing their job inline:

- **`tester`**: runs the full gates (typecheck, Biome, frontend tests and build, `cargo test`, strict clippy) and reports missing scenario coverage; use it to gate `/implement` and `/verify`.
- **`code-reviewer`**: reviews the diff against the engineering invariants, correctness, the `.claude/rules/` conventions, security, DOM-consumer reach, and stale descriptions, from a fresh context; used by `/verify`.
- **`verifier`**: proves or refutes each claim of a change by its tests and by driving the built app (the `run-glyph` skill), from a fresh context; used by `/verify`.
- **`builder`**: runs the production `pnpm tauri build` and reports bundle/binary size and warnings.
- **`ui-inspector`**: audits components for accessibility, platform-adaptive styling, and dark mode.

## Community & Project Files

- [README.md](README.md): Project overview, installation, and usage
- [CONTRIBUTING.md](CONTRIBUTING.md): Development setup, commands, conventions, workflow, and release process
- [SECURITY.md](SECURITY.md): Security vulnerability reporting policy
- [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md): PR template (always use when creating PRs)
- [.github/ISSUE_TEMPLATE/](.github/ISSUE_TEMPLATE/): Bug report and feature request (spec) templates

When creating PRs, always follow the PR template. When creating issues, use the appropriate issue template.

### Closing issues from PRs and commits

To auto-close an issue, GitHub only recognizes these keywords in a PR description or commit message, each followed directly by `#<number>`: `close`, `closes`, `closed`, `fix`, `fixes`, `fixed`, `resolve`, `resolves`, `resolved`.

Do **not** use `closing` (or `closed out`, `fixing`, `resolving`, or any other variant). GitHub does not treat those as keywords, so the issue silently stays open. Write `Closes #110`, never `closing #110`.

## Architecture

- **Backend** (`src-tauri/src/`): Rust (Tauri commands, file watcher via `notify` crate, plugin setup, the native macOS menu)
- **Frontend** (`src/`): React 19 (components, hooks, styles)
- **Styling**: Tailwind CSS v4 + CSS custom properties for platform-adaptive theming
- **State**: Plain React hooks (useState/useCallback), no external state library
- File I/O goes through Rust commands, not the Tauri FS plugin directly
- File watching uses `notify` crate with events pushed via Tauri event system
- Launch paths (CLI args, second instance, macOS open events) are queued per window in Rust managed state and taken by the frontend on mount and when nudged

## Component Structure

- `src/components/markdown/`: Markdown rendering (MarkdownViewer, LinkComponent, ImageComponent, MarkdownHeading)
- `src/components/layout/`: App shell (TitleBar, TabBar, Sidebar with WorkspaceSearch, StatusBar, EmptyState)
- `src/components/icons/`: SVG icon components
- `src/components/modals/`: Overlay UI (CommandPalette, `settings/SettingsModal`)
- `src/components/ai/`: AI chat (AIChatPanel)
- `src/plugins/core/<id>/`: Core plugins (bundled, toggled in Settings, Plugins), each self-contained and registered only through the public plugin API; the list is `src/lib/plugins/corePlugins.ts`

## Releases

Run the **Create Release** workflow from GitHub Actions (`create-release.yml`) with the desired version number (e.g. `0.5.0`). It bumps the version, commits to `main`, and pushes the `vX.Y.Z` tag that triggers `release.yml`, which builds every platform and publishes to every channel; the Releases section of [CONTRIBUTING.md](CONTRIBUTING.md) lists the steps and the channels.

Do **not** create releases manually with `gh release create` or push tags by hand. Use the workflow. The one exception is a prerelease tag (`v0.30.0-rc.1`) on a pull request's head, which rehearses a change to `release.yml` and publishes only a GitHub prerelease; see "Rehearsing a release workflow change" in [CONTRIBUTING.md](CONTRIBUTING.md).

Releases are not always cut from main's tip: hotfixes may build on a previous tag's lineage (v0.15.2 did), so "latest release" does not imply "contains everything merged". Before wiring CI or satellite repos to the latest release, verify the feature is in the tag: `git merge-base --is-ancestor <feature-sha> <tag>`.

## Key Files

- `src-tauri/tauri.conf.json`: App window config, bundle settings, and (via `bundle.fileAssociations`) the markdown and D2 extension lists
- `src-tauri/extensions.json`: Extension lists for the types that are not OS file associations (canvas, notebook, image, media). Together with `tauri.conf.json` this is the single source of truth for every extension: `build.rs` generates the Rust consts and `src/lib/extensionConfig.ts` reads the same files
- `src-tauri/preview.json`: The document size cap shared by the Windows preview handler (its `build.rs`), Quick Look (generated by `scripts/build-quicklook.mjs`) and, through `src/lib/previewDocument.ts`, the web viewer and the app's share link
- `src-tauri/linux/`: The Linux desktop entry template and the shared-mime-info package (`glyph.xml`) that types Markdown and D2 files for the desktop. The package repeats the extension lists as globs, and `scripts/desktop-entry.test.mjs` fails when they drift from `tauri.conf.json`
- `src-tauri/capabilities/default.json`: Tauri permission grants
- `src-tauri/menu.json`: The app menu's items, shortcuts and enabled states, which the native macOS menu and the in-app menu on Windows and Linux are both built from
- `src/hooks/useTabs.ts`: Core file/workspace loading and tab state (CLI args + dialog)
- `src/components/App.tsx`: Provider stack and theme injection
- `src/components/AppShell.tsx`: Window layout under the providers, and the wiring of menu events, shortcuts and autosave
- `src/lib/settings.ts`: Settings types, defaults, and constants
- `src/contexts/SettingsProvider.tsx`: Settings persistence via Tauri store
