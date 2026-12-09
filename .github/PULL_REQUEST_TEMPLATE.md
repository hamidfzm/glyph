## Summary

<!-- Brief description of what this PR does -->

## Changes

<!-- List the key changes -->

-

## Risk classification

<!-- Check every area this PR touches. Each checked area requires the invariants at stake (if any) and evidence below. If none apply, check the last box. -->

- [ ] Persistence / data loss
- [ ] Asynchronous ordering / races
- [ ] Destructive lifecycle (close, unmount, workspace switch, app exit)
- [ ] Filesystem / IPC surface
- [ ] Untrusted rendering (Markdown, plugins, links)
- [ ] Secrets / credentials
- [ ] Network
- [ ] Migrations / persisted-format changes
- [ ] Accessibility
- [ ] Bundle size / startup
- [ ] No risk areas touched

### Invariants at stake and evidence

<!-- For each checked area: which invariants from docs/engineering-invariants.md apply, and which tests (or reasoning) prove them. Example: "INV-3: stale write cannot clobber newer edit; covered by useTabs.saving.test.tsx 'newer edit lands during an in-flight write'." -->

## Verification

<!-- Done means proof (.claude/rules/verification.md has the tiers and the format). Declare the tier `node scripts/risk-tier.mjs` prints, or a higher one. From T1 up, give every claim this PR makes a row: the test that asserts it, or what was done in the running app and what it showed. CI's Proof check fails an undeclared or lower tier, and from T1 up an empty or unproven row, or an empty Invariants, Dismissed or Not reached line. -->

Tier: T

| Claim | Proof |
| --- | --- |
|  |  |

Invariants:
Dismissed:
Not reached:

- [ ] Used on macOS
- [ ] Used on Windows
- [ ] Used on Linux

## Screenshots

<!-- Any change people can see: before and after of the same view, as .claude/rules/screenshots.md says. Otherwise, replace the table with one line on why there is nothing to show. -->

| Before | After |
| --- | --- |
|  |  |
