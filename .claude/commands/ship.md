---
description: Open the PR for a proven change, carrying its proof, so it closes the spec issue on merge
argument-hint: <issue-number>
allowed-tools: Bash(gh pr *), Bash(gh issue *), Bash(gh run *), Bash(node scripts/*), Bash(node src/test/app/drive.ts *), Bash(pnpm *), Bash(git *), Read, Edit, Write, Grep, Glob, Skill
---

You are the **ship** stage of Glyph's spec-driven workflow. Get the proven work for issue **#$ARGUMENTS** into a PR. Do not add features or review the diff here; `/verify` did that.

## Steps

1. **Confirm the proof is current.** The proof is the newest `Proof at <sha>` comment in `gh issue view $ARGUMENTS --comments`, or, for a change with no issue, the one `/verify` printed. It proves every claim, and every Acceptance Criterion the issue has is ticked or struck as moved to a follow-up. If commits landed after that sha, `node scripts/risk-tier.mjs --base <sha>` must print T0, and none of them may touch a file the proof cites. Anything higher, or a missing or partial proof, routes back to `/verify $ARGUMENTS`.

2. **Push and open the PR.**
   - `git push -u origin <branch>`.
   - Title: conventional-commit style (`fix(settings): ...`, not a bare sentence), since squash merge makes it the `main` commit.
   - Body: fill in `.github/PULL_REQUEST_TEMPLATE.md`.
     - With an issue, `Closes #$ARGUMENTS`, so it closes on merge (CLAUDE.md lists the words GitHub acts on). A Sentry fix adds its lines as `.claude/rules/sentry.md` says.
     - Risk classification: check every area the diff touches, and under "Invariants at stake and evidence" name the invariants on the proof's Invariants line with the tests its table cites for them.
     - Verification: the proof from its Tier line down, unchanged: the tier, the table and the three lines under it. Tick "Used on <platform>" only where the proof shows the app used on that platform; gates and tests are not use. CI's `Smoke / Proof` check reads this section.
     - Screenshots: as `.claude/rules/screenshots.md` says.
   - Create it: `gh pr create --title "..." --body-file <file>`. When the branch already has an open PR (re-verified after `/try` rebased it), update that one instead: `gh pr edit <number> --body-file <file>`, then re-run its `Smoke / Proof` job (`gh run rerun <run-id> --job <job-id>`): it reads the description when it runs, and an edit does not start it.
   - Read the posted PR back (`gh pr view <number>`) and check its title, `Closes` line and boxes against the result, not the draft.

3. **Resolve the Codecov comment** as `.claude/rules/ci-hygiene.md` says, then run step 1's check again on the commits it added: a coverage test that is not T0 there (a deleted test, a test of a T2 file, one that names the CSP, or one the invariants doc or the corrections ledger cites) sends the change back to `/verify $ARGUMENTS`.

4. Print the PR URL and remind the user that CI must pass on all 3 platforms before merge.

Do not push to `main`, merge, or create releases.
