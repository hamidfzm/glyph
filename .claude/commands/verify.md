---
description: Prove a change before it ships. Computes its risk tier, has fresh agents review it and prove each claim, and posts the proof on the issue
argument-hint: <issue-number>
allowed-tools: Bash(gh issue *), Bash(node scripts/*), Bash(pnpm *), Bash(cd src-tauri && cargo *), Bash(git *), Read, Edit, Write, Grep, Glob, Agent, Skill
---

You are the **verify** stage of Glyph's spec-driven workflow, between `/implement` and `/ship`: you turn "done" into proof under `.claude/rules/verification.md`. You orchestrate and fresh agents judge, so do not review the diff or certify a claim yourself.

## Steps

1. **Fix the claims and the commit.**
   - With an issue (`$ARGUMENTS`; ask for the number when none is given), read the whole thread: `gh issue view $ARGUMENTS --comments`. The claims are its Acceptance Criteria, word for word. A bug report has none: its claims are its Expected Behavior, and that its Steps to Reproduce no longer show the Actual Behavior.
   - Without an issue (a security fix, which `.claude/rules/security.md` keeps off the tracker, or a fix straight from a Sentry issue), the claims are what the commits say the change does.
   - The proof is for a commit, so commit any work in progress first. The range is `$(git merge-base origin/main HEAD)..HEAD`.

2. **Compute the tier.** `node scripts/risk-tier.mjs`. Raise it when the change does something its paths cannot show (an existing setting or file format changes meaning, a destructive operation); never lower it.

3. **Run the tier's checks at HEAD.** Brief each agent with the claims, the range and the tier, and nothing else: no summary of the work, no reasoning from the plan, no guess at what they will find.
   - T0: `tester` and `verifier` in parallel, in one message. The gate output is the proof, and the verifier cites the file and lines that show each claim, building nothing.
   - T1 and T2: `tester` and `code-reviewer` in parallel, in one message, then `verifier` once `tester` is done: both build into `dist/`.
   - T2, last and alone: `cargo mutants --in-place --file <file>` in `src-tauri/` for each mutation-scoped file the script listed. It rewrites those sources while it runs, so nothing else may build or read them meanwhile. Judge what it misses by the Mutation testing section of `docs/engineering-invariants.md`: a miss only because this platform does not compile the code is not a finding.

4. **Act on the findings.** Fix each gate failure, critical finding and refuted claim in a new commit; a finding you dismiss gets a one-line reason on the proof's Dismissed line. Run the self-review skill before that commit, and the codify skill in it when the same mistake could recur. A fix moves HEAD and the proof describes one commit, so run step 3 again at the new HEAD.

5. **Write the proof** for HEAD in the rule's format, under a first line reading `Proof at <short sha>` (plain text, not a heading, which would end the PR's Verification section): the verifier's table and Not reached line, and `code-reviewer`'s counterexample attempts on the Invariants line. The proof check reads each of the three lines' text on the label's own line, not in a list under it.
   - With an issue, post it: `gh issue comment $ARGUMENTS --body-file <file>`. When the thread's latest comment is your own earlier proof, replace it (`--edit-last`) instead of adding another. Then tick in the issue body exactly the acceptance criteria the table proves (`gh issue edit $ARGUMENTS --body-file <file>`).
   - Without one, print it; `/ship` puts it in the PR.

6. **Route.** Every claim proven: the next step is `/ship $ARGUMENTS`. Otherwise list what is unproven or refuted and route back to `/implement $ARGUMENTS`, or ask the user whether to move a claim to a follow-up issue (rule 1).
