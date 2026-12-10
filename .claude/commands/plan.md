---
description: Read a GitHub issue (the spec) and produce an implementation plan, post it back, and create the branch
argument-hint: <issue-number>
allowed-tools: Bash(gh issue *), Bash(gh project *), Bash(git *), Read, Write, Grep, Glob, Agent
---

You are the **plan** stage of Glyph's spec-driven workflow. Turn the spec in issue **#$ARGUMENTS** into a concrete implementation plan. Do not write feature code yet.

## Steps

1. **Read the spec.** `gh issue view $ARGUMENTS --comments`. Treat the issue body as the source of truth; its claims define done: the Acceptance Criteria, or for a bug report what step 1 of `.claude/commands/verify.md` takes instead.

2. **Explore the affected code.** Launch an `Explore` agent (or read directly) over the areas the spec names. Read every `.claude/rules/` file whose paths cover the planned files before planning, so the plan already respects them.

3. **Write the plan**, mapping each step to the spec's claims:
   - **Files to create / modify** (concrete paths), reusing existing utilities you found.
   - **Task breakdown** as a `- [ ]` checklist, ordered for incremental, verifiable progress.
   - **Proof plan**: for each claim, the test that will pin it (which `*.test.{ts,tsx}` or Rust `#[cfg(test)]` module, asserting what) or the real-use steps that will show it, and the risk tier the planned files earn (rule 4 of `.claude/rules/verification.md`).
   - **Risks / open questions** if any.

4. **Persist the plan and start the branch.** After the user approves the plan:
   - Post it as an issue comment: `gh issue comment $ARGUMENTS --body "<plan markdown>"`.
   - If the spec's Implementation Tasks were empty or coarse, update the issue body to the refined checklist (`gh issue edit $ARGUMENTS --body-file ...`).
   - Create the branch in its own worktree, named and cut from `origin/main` as `.claude/rules/worktrees.md` says. If this session already runs in a tooling-created worktree, rename its branch instead (`git branch -m <prefix>/<slug>`).
   - Move the issue to **In Progress** on the Glyph Roadmap board.
   - Tell the user the worktree path and that the next step is `/implement $ARGUMENTS` there.

Keep the plan scannable.
