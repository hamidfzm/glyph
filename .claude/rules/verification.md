# Verification Rules

Glyph ships fast by making proof cheap and review proportional, not by trusting a "done". Five rules, adapted from [How to Verify AI-Generated Code: 5 Rules](https://www.mindstudio.ai/blog/ai-coding-verification-rules-2027). Tools check what they can (`scripts/risk-tier.mjs`, CI's `Smoke / Proof` check, the corrections ledger's test); the `/verify` stage carries the rest.

## 1. Done means proof

A claim is done when evidence a reader can check backs it, at the commit being shipped, or at an ancestor of it when every commit since is T0. "Tests pass" proves nothing about a claim unless a named test asserts that claim. Evidence that counts:

- **A test that pins the claim**: its name, file, and the assertion that fails if the claim breaks. A test that proves a bug fix's claim, and from T2 every new test cited as proof, is seen failing on the base first. A claim that behavior is unchanged cites a test that passes on both.
- **Real use**: what was done in the built app and what it showed (run-glyph skill), with a screenshot when a person can see the result.
- **The file and lines that show it**, for a T0 change, whose gate output proves the rest.

`/verify` writes the proof and `/ship` carries it, from its Tier line down and unchanged, into the PR's Verification section, where CI checks it (`scripts/check-pr-body.mjs`):

```md
Tier: T1 (`node scripts/risk-tier.mjs` at <sha>)

| Claim | Proof |
| --- | --- |
| <claim, as written> | `src/lib/<module>.test.ts` "<test name>"; real use: opened a copy of samples/README.md, clicked Edit mode, typed a line, the status bar showed 3,720 words |

Invariants: INV-3, counterexample tried (a save overlapping a rename) and held. Or: none touched.
Dismissed: <finding>, because <one line>. Or: none.
Not reached: <what nobody ran, such as a native menu>. Or: nothing.
```

The three lines under the table are part of the proof: the reviewer's counterexample attempts, the reason for each finding not acted on, and what no one ran. A proof cell holds only evidence; anything unverified goes on the Not reached line.

A claim with no evidence is unproven and stays unticked. It ships only once proven, or, with the user's agreement, moved to a follow-up issue that this one links, and struck from this one's criteria. Never write a proof for a step that did not run.

## 2. Use it as a real user

A change a user can reach is exercised the way they reach it: the built app, opened on a document, driven by clicks and keys, read back from the screen. Importing a function and logging its output is a unit test, not use. The run-glyph skill (`.claude/skills/run-glyph/SKILL.md`) is the verified recipe. What it cannot reach goes on the Not reached line: native menus and OS dialogs, and everything off Linux, where the driver does not run; `/try` is where a person covers those.

## 3. The author never reviews or verifies its own work

The agent that wrote a change does not review it and does not certify its claims. `/verify` hands both jobs to fresh subagents (`code-reviewer`, `verifier`) that get the claims, the commit range and the tier, never the author's summary or reasoning, which would anchor them. The author fixes what they find. Dismissing a finding takes a one-line reason on the proof's Dismissed line; arguing it away in conversation does not count. The self-review skill is the author's hygiene pass before that, not a review.

## 4. Scrutiny follows the risk tier

Reversible changes take the fast lane; one-way doors get the heavy gates. `node scripts/risk-tier.mjs` computes the tier from the changed paths, and it is a floor: an author may raise it (for example for a persisted-format change in a T1 file), never lower it.

- **T0** is docs and source test files, except a deleted test, a test of a T2 file, a test the invariants doc or the corrections ledger cites, a test that names the CSP, a Markdown test fixture, and the files that decide what every change must prove (every rule in `.claude/rules/`, this file among them, CLAUDE.md with its gates, the invariants doc, the workflow's commands and skills, whose front matter can also grant their agents tools, the agents, and the corrections ledger with its test), which are T1.
- **T2** is the owners named in [docs/engineering-invariants.md](../../docs/engineering-invariants.md), as the base had them or as the change has them, every Rust file that defines a Tauri command and the one that registers them, and the script's `ONE_WAY_DOORS` (capabilities and every Tauri config, CI and release, the proof check itself, sync, the plugin API, the Markdown sanitizer, the exports that mount a document's rendered HTML, telemetry, the donation addresses).
- **T1** is everything else.

| | T0 | T1 | T2 |
| --- | --- | --- | --- |
| Gates (CLAUDE.md) | yes | yes | yes |
| `code-reviewer` (fresh) | no | yes | yes |
| `verifier` (fresh) | every claim, by the file and lines that show it | every claim | every claim |
| Real use | no | when a user can reach the change | when a user can reach the change, including the failure path |
| Test seen failing on the base | no | for a bug fix's claim | every new test cited as proof |
| Mutation run | no | no | the files in `src-tauri/.cargo/mutants.toml` scope, judged as the invariants doc's Mutation testing section says |
| Human | merges | merges on the proof | reads the proof, Invariants line included, then merges |

From T1 up, a change that touches an invariant also gets a counterexample attempt per invariant from `code-reviewer` and the adversarial matrix rows that apply from `verifier`.

## 5. Every correction becomes a permanent automated check

When the user, a reviewer, CI or Codecov corrects a mistake that could recur, fixing the instance is half the job: the other half is a check that fails on the mistake, so no one has to catch it again. The codify skill (`.claude/skills/codify/SKILL.md`) picks the strongest layer that can express it (types, a lint rule, a test, a repo-wide check, a hook) and falls back to prose only when none can. A correction a check catches lands in the ledger, [docs/corrections.md](../../docs/corrections.md), whose own test fails when an entry points at a check that no longer exists; one that only prose can carry sharpens the rule it broke, as codify says.
