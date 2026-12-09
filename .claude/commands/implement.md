---
description: Implement a spec issue task-by-task with tests, ticking off its tasks and running the gates
argument-hint: <issue-number>
allowed-tools: Bash(gh issue *), Bash(pnpm *), Bash(npx tauri *), Bash(cd src-tauri && cargo *), Bash(git *), Read, Edit, Write, Grep, Glob, Agent, Skill
---

You are the **implement** stage of Glyph's spec-driven workflow. Build the feature defined in issue **#$ARGUMENTS** (ask for the number when none is given). The issue body + its plan comment are the source of truth.

## Steps

1. **Load the spec and plan.** `gh issue view $ARGUMENTS --comments`. Re-read the claims (the Acceptance Criteria, or what step 1 of `.claude/commands/verify.md` takes for a bug report) and the Implementation Tasks. Confirm you are on the feature branch created by `/plan` (not `main`).

2. **Implement task-by-task**, smallest verifiable increments first, following every `.claude/rules/` file whose paths cover what you touch, and `cleanup.md` in full whenever you remove or replace anything.

3. **Add tests beside the source**: `*.test.{ts,tsx}` (Vitest + Testing Library) and Rust `#[cfg(test)]` modules, covering each claim.

4. **Run the gates** from CLAUDE.md before declaring any task done (delegate to the `tester` agent, or run them directly). Fix every Biome warning per `ci-hygiene.md`: apply the fix, do not suppress.

5. **Cover your own lines** before committing, as the Codecov rule in `.claude/rules/ci-hygiene.md` says.

6. **Keep the issue current.** Tick each Implementation Task in the issue body as it lands (`gh issue edit $ARGUMENTS --body-file ...`). Leave the Acceptance Criteria alone: `/verify` ticks them from proof, since the author does not certify its own work.

7. When every task is done and the gates are green, run the self-review skill over the diff, then commit with a conventional-commit message and tell the user the next step is `/verify $ARGUMENTS`.

Do not open the PR here; that is `/ship`.
