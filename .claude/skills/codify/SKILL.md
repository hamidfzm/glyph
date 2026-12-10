---
name: codify
description: Turn a correction into a permanent automated check, so the mistake fails a gate instead of waiting for a reviewer. Use whenever the user corrects your work or rejects a change, or review, CI or Codecov flags a mistake that could recur.
---

# Codify a correction

Fixing the instance is half the job; this skill does the other half (rule 5 of `.claude/rules/verification.md`). Run it in the same change as the fix.

## 1. Name the mistake as a rule

One sentence a check could test: "a reusable workflow never gets `secrets: inherit`", not "be careful with secrets". A one-off with no general shape (a typo, a wrong number in one place) needs no check: say so and stop.

## 2. Pick the strongest layer that can express it

Try them in order and stop at the first that fits:

1. **Types or structure** that make the wrong state unrepresentable: a union of literals, a required field, a function that is the only way in.
2. **A lint rule:** Biome in `biome.json` (`noRestrictedImports` patterns and their messages, a rule's level), clippy for Rust.
3. **A test beside the source** asserting the corrected behavior: the regression test for a bug, the denial test for a guard.
4. **A repo-wide check** in `scripts/corrections.test.mjs`, for conventions that span files (agent instructions, workflows, test layout).
5. **A hook or CI step** for what is not in the tree: commit messages and identities (`scripts/check-ai-attribution.sh`), the PR description (`scripts/check-pr-body.mjs`).
6. **Prose**, only when none of the above can express it: sharpen the line the mistake broke, in the `.claude/rules/` file whose paths cover it, or, for code style, in the self-review checklist with its worked example (that skill's Self-improvement section). Say why it cannot be automated. Prose is the last resort because an agent can skip it.

Extend an existing check before adding a new one, and keep each check fast and free of false positives: a check people learn to bypass is worse than none.

## 3. Prove the check catches the mistake

Run it against the mistaken version (revert the fix, or reintroduce the bad shape in a scratch copy) and watch it fail with a message that says what to do instead; then run it against the fix and watch it pass. A check never seen failing proves nothing.

## 4. Record it

A check gets a row in `docs/corrections.md` (prose gets none; the sharpened line is its record): the correction in one line, and the check as its backticked path plus, when that file holds several checks, the quoted test name or message text. The ledger's own test fails if the pointer goes stale. Commit the check, the ledger row and the fix together.
