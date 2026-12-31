---
paths:
  - "src/**/*.{ts,tsx}"
  - "src-tauri/**/*.rs"
  - "README.md"
  - "samples/**"
  - ".github/release-install.md"
---

# Documentation Rules

**`README.md` is a lean overview, not a changelog.** Its `## Features` list stays short: one terse line per capability, grouped by the existing subsections. Do **not** add a bullet for every feature. Most changes need no README edit at all; release notes and the PR history are the changelog.

Only touch the Features list when a change adds a genuinely new *category* of capability (a new file type, export target, sync backend, etc.), and even then fold it into an existing terse bullet rather than adding a new one where possible. Incremental additions to an existing capability (another shortcut, another toggle, another provider) do not get their own bullet.

When a feature is worth documenting, still update in the same commit:

- **`samples/README.md`**: showcase new markdown syntax where applicable. The `samples/` folder also doubles as a demo workspace, so add or update sibling files when introducing workspace-level features (wikilinks, backlinks, etc.)

Treat this as part of the feature's definition of done, not a follow-up.

## Install instructions live in three places

Install commands (Homebrew, winget, Chocolatey, Scoop, Snap, AUR, PPA, apt, dnf) are duplicated across the ecosystem. Changing any install command means updating **all three in the same delivery**, not just the one that prompted the change:

1. **`.github/release-install.md`** in this repo: `release.yml` puts it at the top of every release's notes, both when it creates the release and when it adds the changelog.
2. **The website**: `glyph-md/glyph-md.github.io`, `src/components/Download.astro`.
3. **The org profile**: `glyph-md/.github`, `profile/README.md`.

The app also carries the matching **update** command for each package manager, in `src/lib/updateChannels.ts`: a package renamed or a channel added or dropped changes it and `src-tauri/src/commands/updates/` too.

`README.md` carries no install commands: its Install section links to the website's download section and the latest release. Don't copy the commands back into it.

Homebrew commands always use fully qualified names (`brew install --cask --force glyph-md/tap/glyph` on macOS, `brew install glyph-md/tap/glyph` on Linux): homebrew-core ships an unrelated `glyph` formula (an ASCII-art converter) that a plain `brew install glyph` resolves to, shadowing the app's CLI with a tool that fails with "Error: input file must be specified."

## Style

- **Don't name implementation libraries in user-facing copy.** Feature bullets describe what the user gets ("Markdown editor mode: syntax highlighting, line numbers", not "Editor mode with CodeMirror 6"). Implementation details belong in `CONTRIBUTING.md`'s architecture section or PR descriptions.
- Exceptions: KaTeX and Mermaid stay named because the library identity *is* the feature contract; users recognize the syntax (`$...$`, ` ```mermaid `) by the library name. If the library is just an internal choice, leave it out.
