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
