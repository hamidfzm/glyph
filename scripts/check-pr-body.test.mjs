import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkPrBody } from "./check-pr-body.mjs";

const SCRIPT = path.join(import.meta.dirname, "check-pr-body.mjs");

const T0 = { tier: 0, reasons: [{ file: "README.md", tier: 0, why: "docs" }] };
const T2 = {
  tier: 2,
  reasons: [
    { file: "README.md", tier: 0, why: "docs" },
    { file: "src/hooks/useDocumentSave.ts", tier: 2, why: "INV-1 owner" },
  ],
};

const BELOW = "Invariants: none touched.\nDismissed: none.\nNot reached: nothing.";
const BELOW_LABELS = ["Invariants", "Dismissed", "Not reached"];
const PROVEN = '| Saves | `a.test.ts` "saves" |';

const body = (tier, rows) => `## Summary

Saves survive a rename.

## Verification

<!-- Tier: T0 in a comment is not a declaration -->

Tier: ${tier}

${BELOW}

| Claim | Proof |
| --- | --- |
${rows}

## Testing
`;

describe("PR description proof check", () => {
  it("passes a declared tier at or above the diff's with every claim proven", () => {
    const proven = '| Save lands at the new path | `useTabs.saving.test.tsx` "renamed tab saves at its new path" |';
    expect(checkPrBody(body("T2", proven), T2)).toEqual([]);
  });

  it("passes a test seen failing on the base, and a step named as not reached below the table", () => {
    const proven = '| Save lands at the new path | `useTabs.saving.test.tsx` "renamed tab saves": failed on the base, passes at HEAD |';
    const withNotReached = body("T2", proven).replace(
      "\n\n## Testing",
      "\n\nNot reached: the native Save As dialog (unverified).\n\n## Testing",
    );
    expect(checkPrBody(withNotReached, T2)).toEqual([]);
  });

  it("passes a T0 change with no proof table", () => {
    expect(checkPrBody("## Verification\n\nTier: T0\n", T0)).toEqual([]);
  });

  it("asks for a tier when none is declared, ignoring comments", () => {
    expect(checkPrBody(body("T", ""), T0)).toEqual([
      'Declare the tier in the Verification section: "Tier: T0".',
    ]);
  });

  it("reads only what GitHub shows: text after a closed comment, nothing after an unclosed one", () => {
    expect(checkPrBody("## Verification\n\n<!-- note -->Tier: T0\n", T0)).toEqual([]);
    expect(checkPrBody("## Verification\n\n<!-- note\nTier: T0\n", T0)).toEqual([
      'Declare the tier in the Verification section: "Tier: T0".',
    ]);
  });

  it("reads a `<!--` inside a code span as text, as GitHub shows it", () => {
    const summary = "## Summary\n\nThe check skips `<!--` comments.\n\n";
    expect(checkPrBody(`${summary}${body("T2", '| Comments hidden | `x.test.mjs` "skips comments" |')}`, T2)).toEqual([]);
    expect(checkPrBody(body("T1", "| Comments hidden | `<!--` handling: unproven |"), T0)).toEqual([
      'Not proven yet: "Comments hidden". Prove it, or descope it as the rules say.',
    ]);
  });

  // Each of these hid an unproven row from the check while GitHub showed it (review of #1130).
  it("shows a mid-line `<!--` that never closes, and a double-backtick span, as GitHub does", () => {
    const unproven = (cell) => body("T2", `| Saves | ${cell} |\n| Loads | unproven |`);
    for (const cell of ['`a.test.ts` "saves" <!--', "``<!--`` in `a.test.ts`"]) {
      expect(checkPrBody(unproven(cell), T2)).toEqual([
        'Not proven yet: "Loads". Prove it, or descope it as the rules say.',
      ]);
    }
  });

  it("pairs quotes and code spans within a line, so a stray one hides nothing", () => {
    expect(checkPrBody(body("T1", '| Fits | a 13" screen, unproven |'), T0)).toEqual([
      'Not proven yet: "Fits". Prove it, or descope it as the rules say.',
    ]);
    const stray = 'A 13" screen and a ` key.\nclosing #12\n\n## Verification\n\nTier: T0\n';
    expect(checkPrBody(stray, T0)).toEqual([
      '"closing #12" does not close the issue on merge; write "Closes #N".',
    ]);
    for (const cell of ['"TBD"', "`unproven`"]) {
      expect(checkPrBody(body("T1", `| Saves | ${cell} |`), T0)).toEqual([
        'Not proven yet: "Saves". Prove it, or descope it as the rules say.',
      ]);
    }
  });

  it("keeps a fence open past a line that carries an info string", () => {
    const fenced = "## Verification\n\n```md\n```js\nTier: T2\n| Saves | `a.test.ts` |\n```\n";
    expect(checkPrBody(fenced, T2)).toContain('Declare the tier in the Verification section: "Tier: T2".');
  });

  it("reads a table without outer pipes, and a backtick line that is not a fence, as GitHub does", () => {
    const proven = '| Loads | `a.test.ts` "loads" |';
    const bare = "Claim | Proof\n--- | ---\nSaves | unproven\n\n| Claim | Proof |\n| --- | --- |\n" + proven;
    const notFence = "```a`b\n| Claim | Proof |\n| --- | --- |\n| Saves | unproven |\n```";
    for (const table of [bare, notFence]) {
      expect(checkPrBody(`## Verification\n\nTier: T1\n\n${BELOW}\n\n${table}\n`, T0)).toEqual([
        'Not proven yet: "Saves". Prove it, or descope it as the rules say.',
      ]);
    }
    const prose = '| Saves | real use: the pending write landed, `a.test.ts` "saves" |';
    expect(checkPrBody(body("T1", prose), T0)).toEqual([]);
  });

  it("reads the tables with a claims column, and a claim in any script", () => {
    const second = '| Saves | `a.test.ts` "saves" |\n\n| Other | Head |\n| --- | --- |\n| z | unproven |';
    expect(checkPrBody(body("T1", second), T0)).toEqual([]);
    expect(checkPrBody(body("T1", '| \u4fdd\u5b58 | `a.test.ts` "saves" |'), T0)).toEqual([]);
  });

  it("takes the tier only from the Verification section, outside fenced code", () => {
    const fenced = "## Verification\n\n```md\nTier: T0\n```\n";
    const elsewhere = "## Summary\n\nTier: T0\n\n## Verification\n";
    for (const text of [fenced, elsewhere, ""]) {
      expect(checkPrBody(text, T0)).toEqual(['Declare the tier in the Verification section: "Tier: T0".']);
    }
  });

  it("reads a description saved with CRLF line endings", () => {
    const proven = '| Saves | `useTabs.saving.test.tsx` "renamed tab saves" |';
    expect(checkPrBody(body("T2", proven).replaceAll("\n", "\r\n"), T2)).toEqual([]);
  });

  it("refuses a declared tier below the diff's and names the files that raised it", () => {
    const problems = checkPrBody(body("T1", "| a | b |"), T2);
    expect(problems).toEqual([
      "Declared T1, but the diff is T2:",
      "  T2 src/hooks/useDocumentSave.ts (INV-1 owner)",
    ]);
  });

  it("from T1 up, refuses an empty table, a half row, and an unproven claim", () => {
    expect(checkPrBody(body("T1", "|  |  |"), T0)).toEqual([
      "From T1 up, the Verification table lists each claim with its proof.",
    ]);
    expect(checkPrBody(body("T1", "| Saves |  |"), T0)).toEqual([
      'A row needs both a claim and a proof: "Saves".',
    ]);
    for (const proof of [
      "<b>none</b>",
      "<em>pending</em>",
      "pending<br>",
      "unproven",
      "unverified: needs the native menu",
      "refuted by step 2",
      "TBD",
      "todo",
      "n/a",
      "not yet run",
      "not proven",
      "not verified",
      "untested",
      "unproved",
      "TBA",
      "none",
      "pending",
      // A bare "nothing yet" passed once punctuated or quoted (review of #1130).
      "None.",
      "Pending.",
      "`none`",
      '"pending"',
      "\u201cunproven\u201d",
      "not  tested",
      "Not reached: native menu",
      "to do",
      "none yet",
      "No proof",
      "pending review",
      "<proof>",
      "To-do",
      "to do.",
      "WIP",
      "not done",
      "not applicable",
    ]) {
      expect(checkPrBody(body("T1", `| Saves | ${proof} |`), T0)).toEqual([
        'Not proven yet: "Saves". Prove it, or descope it as the rules say.',
      ]);
    }
    // Prose that only uses the words is a proof, and so is a name that holds them (review of #1130).
    expect(checkPrBody(body("T1", '| Saves | used the app to do a save; `a.test.ts` "saves" |'), T0)).toEqual([]);
    expect(checkPrBody(body("T1", "| Watches once | `watcher::tests::does_not_run_twice` |"), T0)).toEqual([]);
  });

  // Only the first two columns were read, so a leading "#" column hid the proof (review of #1130).
  it("reads the columns headed Claim and Proof, wherever they are", () => {
    const numbered = body("T1", "").replace("| Claim | Proof |\n| --- | --- |", "| # | Claim | Proof |\n| --- | --- | --- |");
    expect(checkPrBody(`${numbered.replace("\n\n## Testing", "| 1 | Saves | unproven |\n\n## Testing")}`, T0)).toEqual([
      'Not proven yet: "Saves". Prove it, or descope it as the rules say.',
    ]);
    // With no Proof column, the proof is the column after the claim, never the claim itself.
    const evidence = numbered.replace("| # | Claim | Proof |", "| # | Claim | Note |");
    expect(checkPrBody(evidence.replace("\n\n## Testing", "| 1 | Saves | unproven |\n\n## Testing"), T0)).toHaveLength(1);
    // Headers in bold, in the plural or in other words still name the columns (review of #1130).
    for (const header of ["| # | **Claim** | **Proof** |", "| # | Claims | Proofs |", "| # | Criterion | Evidence |"]) {
      const renamed = numbered.replace("| # | Claim | Proof |", header);
      expect(checkPrBody(renamed.replace("\n\n## Testing", "| 1 | Saves | TBD |\n\n## Testing"), T0)).toEqual([
        'Not proven yet: "Saves". Prove it, or descope it as the rules say.',
      ]);
    }
    // A header and delimiter row of different widths is no table on GitHub.
    const notTable = body("T1", "| Saves | unproven |").replace("| Claim | Proof |\n", "| Claim | Proof | Extra |\n");
    expect(checkPrBody(notTable, T0)).toEqual(["From T1 up, the Verification table lists each claim with its proof."]);
  });

  it("reads a tier declared in bold, as a list item, or in lower case", () => {
    for (const line of ["**Tier:** T2", "**Tier**: T2", "- Tier: T2", "Tier: t2"]) {
      const declared = body("T2", '| Saves | `a.test.ts` "saves" |').replace("Tier: T2", line);
      expect(checkPrBody(declared, T2)).toEqual([]);
    }
  });

  it("finds the Verification section at any heading level, up to the next heading at its level", () => {
    const nested = body("T2", "| Saves | `a.test.ts` \"saves\" |").replace("## Verification", "### Verification");
    expect(checkPrBody(nested, T2)).toEqual([]);
    expect(checkPrBody(nested.replace("### Verification", "   ### Verification"), T2)).toEqual([]);
    const later = body("T2", "| Saves | `a.test.ts` \"saves\" |").replace("\nTier: T2", "\n#### Steps\n\nTier: T2");
    expect(checkPrBody(later, T2)).toEqual([]);
    // An earlier "Verification notes" section declared the tier the real one lacked (review of #1130).
    const notes = body("T0", "| Saves | `a.test.ts` \"saves\" |").replace("## Verification", "## Verification notes\n\nTier: T2\n\n## Verification ##");
    expect(checkPrBody(notes, T2)).toContain("Declared T0, but the diff is T2:");
  });

  it("refuses a row whose claim or proof is only punctuation, or whose escaped pipe hides the proof", () => {
    expect(checkPrBody(body("T1", "| Saves | - |"), T0)).toEqual(['A row needs both a claim and a proof: "Saves".']);
    expect(checkPrBody(body("T1", "| Splits on a \\| b | unproven |"), T0)).toEqual([
      'Not proven yet: "Splits on a \\| b". Prove it, or descope it as the rules say.',
    ]);
  });

  it("reads a banned word inside a quoted test name or code span as a name, not a verdict", () => {
    const cited = '| Refuses an unproven row | `check-pr-body.test.mjs` "refuses an empty table, a half row, and an unproven claim" |';
    expect(checkPrBody(body("T1", cited), T0)).toEqual([]);
  });

  it("refuses a closing phrase GitHub does not act on, outside code and quotes", () => {
    const words = "closing #110, closed out #111, fixing #112, resolving #113";
    expect(checkPrBody(`${words}\n\n## Verification\n\nTier: T0\n`, T0)).toEqual(
      ["closing #110", "closed out #111", "fixing #112", "resolving #113"].map(
        (phrase) => `"${phrase}" does not close the issue on merge; write "Closes #N".`,
      ),
    );
    expect(checkPrBody("Closing  #12\n\n## Verification\n\nTier: T0\n", T0)).toHaveLength(1);
    expect(checkPrBody("closing hamidfzm/glyph#12\n\n## Verification\n\nTier: T0\n", T0)).toHaveLength(1);
    // `<!-->` is a whole comment, so what follows it is shown.
    expect(checkPrBody("<!-->\nclosing #12\n\n## Verification\n\nTier: T0\n", T0)).toHaveLength(1);
    expect(checkPrBody("<!--->\nclosing #12\n\n## Verification\n\nTier: T0\n", T0)).toHaveLength(1);
    const quoted = 'Never write `closing #110` or "fixing #111".\n\n## Verification\n\nTier: T0\n';
    expect(checkPrBody(quoted, T0)).toEqual([]);
  });
  // The template's example row and three lines under the table passed unfilled (review of #1130).
  it("refuses the template's placeholders, and from T1 up asks for the lines below the table", () => {
    const example = '| <claim, as written> | `src/lib/<module>.test.ts` "<test name>"; real use: opened a copy |';
    expect(checkPrBody(body("T1", example), T0)).toEqual(['A row needs both a claim and a proof: "<claim, as written>".']);
    expect(checkPrBody(body("T1", '| Saves | `src/lib/<module>.test.ts` "<test name>" |'), T0)).toEqual([
      'Fill in the template\'s placeholder: "Saves".',
    ]);
    // An entity backtick shows as typed, so it hides no placeholder (review of #1132).
    expect(checkPrBody(body("T1", "| Saves | &#96;<test name, here>&#96; |"), T0)).toEqual(['Fill in the template\'s placeholder: "Saves".']);
    // A code span shows its text, and a line break is no placeholder.
    expect(checkPrBody(body("T1", '| Saves | `a <b c> d` "saves"<br>and reloads |'), T0)).toEqual([]);
    const bare = body("T1", '| Saves | `a.test.ts` "saves" |').replace(`${BELOW}\n\n`, "Dismissed:\n\n");
    expect(checkPrBody(bare, T0)).toEqual([
      'From T1 up, fill the "Invariants:" line below the table (none or nothing, when so).',
      'From T1 up, fill the "Dismissed:" line below the table (none or nothing, when so).',
      'From T1 up, fill the "Not reached:" line below the table (none or nothing, when so).',
    ]);
    expect(checkPrBody(bare.replace("Tier: T1", "Tier: T0"), { tier: 0, reasons: [] })).toEqual([]);
    // Bold that closes the label, or a placeholder after it, left the line empty on GitHub (review of #1130).
    for (const line of [
      "**Dismissed:**",
      "- **Dismissed:**",
      "Dismissed: <finding>",
      "Dismissed: <finding>.",
      "Dismissed: -",
      "Dismissed: a <finding, reason>",
      "Dismissed: TBD",
    ]) {
      expect(checkPrBody(body("T1", '| Saves | `a.test.ts` "saves" |').replace("Dismissed: none.", line), T0)).toEqual([
        'From T1 up, fill the "Dismissed:" line below the table (none or nothing, when so).',
      ]);
    }
    expect(checkPrBody(body("T1", '| Saves | `a.test.ts` "saves" |').replace("Dismissed: none.", "**Dismissed:** none."), T0)).toEqual([]);
    for (const proof of ["pending verification", "to be verified", "will verify after merge", "TBC", "N / A", "_TBD_", "__unproven__", "_not yet_"]) {
      expect(checkPrBody(body("T1", `| Saves | ${proof} |`), T0)).toEqual([
        'Not proven yet: "Saves". Prove it, or descope it as the rules say.',
      ]);
    }
  });

  it("reads the claims table, not a table before it", () => {
    const gates = "| Gate | Result |\n| --- | --- |\n| typecheck | passes |\n\n";
    const both = body("T1", "| Saves | unproven |").replace("| Claim | Proof |", `${gates}| Claim | Proof |`);
    expect(checkPrBody(both, T0)).toEqual(['Not proven yet: "Saves". Prove it, or descope it as the rules say.']);
    // With no Claim column anywhere, the first table, and in it the first column headed by a word.
    const untitled = body("T1", "").replace("| Claim | Proof |\n| --- | --- |\n", "| # | What | How |\n| --- | --- | --- |\n| 1 | Saves | TBD |\n");
    expect(checkPrBody(untitled, T0)).toEqual(['Not proven yet: "Saves". Prove it, or descope it as the rules say.']);
  });

  // Gaps a fresh review of #1130 found in the check itself.
  it("reads an HTML entity as what GitHub shows, not as a word", () => {
    expect(checkPrBody(body("T1", "| Saves | &nbsp; |"), T0)).toEqual(['A row needs both a claim and a proof: "Saves".']);
    expect(checkPrBody(body("T1", "| &#160; | `a.test.ts` |"), T0)).toEqual(['A row needs both a claim and a proof: "&#160;".']);
    for (const label of BELOW_LABELS) {
      expect(checkPrBody(body("T1", PROVEN).replace(new RegExp(`^${label}:.*$`, "m"), `${label}: &nbsp;`), T0)).toEqual([
        `From T1 up, fill the "${label}:" line below the table (none or nothing, when so).`,
      ]);
    }
    expect(checkPrBody(body("T1", "| Saves | `a.test.ts` &amp; real use |"), T0)).toEqual([]);
    // A name that is no entity shows as typed, and a numeric one as the letter it names (review of #1132).
    // An entity backtick or quote shows as typed, so it opens no code span or quote (review of #1132).
    for (const proof of ["`a.test.ts` &TBD;", "`a.test.ts` &wip;", "`a.test.ts` &#84;&#66;&#68;", "&#x54;BD", "tests &#96;not run&#96;", "tests &quot;not run&quot;"]) {
      expect([proof, checkPrBody(body("T1", `| Saves | ${proof} |`), T0)]).toEqual([
        proof,
        ['Not proven yet: "Saves". Prove it, or descope it as the rules say.'],
      ]);
    }
    // A space GitHub renders blank is no word (review of #1132).
    // Including a name this check does not know, which counts as no word, though it still shows as typed for TBD.
    for (const blank of ["&ensp;", "&emsp;", "&thinsp;", "&ZeroWidthSpace;", "&NonBreakingSpace;", "&ThinSpace;", "&NoBreak;", "&numsp;"]) {
      expect([blank, checkPrBody(body("T1", `| Saves | ${blank} |`), T0)]).toEqual([blank, ['A row needs both a claim and a proof: "Saves".']]);
      expect([blank, checkPrBody(body("T1", PROVEN).replace("Dismissed: none.", `Dismissed: ${blank}`), T0)]).toEqual([
        blank,
        ['From T1 up, fill the "Dismissed:" line below the table (none or nothing, when so).'],
      ]);
    }
    expect(checkPrBody(body("T1", PROVEN).replace("Not reached: nothing.", "Not reached: menus &TBD;"), T0)).toEqual([
      'From T1 up, fill the "Not reached:" line below the table (none or nothing, when so).',
    ]);
  });

  it("looks for a banned word on a label line outside its code spans", () => {
    const line = "Dismissed: the rename of `src/lib/wip.ts`, because it is generated.";
    expect(checkPrBody(body("T1", PROVEN).replace("Dismissed: none.", line), T0)).toEqual([]);
    // A line that is only a code span naming a file passes too; only a span that is the word itself is refused (#1132).
    expect(checkPrBody(body("T1", PROVEN).replace("Not reached: nothing.", "Not reached: `src/lib/wip.ts`"), T0)).toEqual([]);
    // But a banned word in a span that is not part of a name still says it, whatever is around it (review of #1132).
    for (const said of ["see `TBD`", "`TBD` for now", "INV-3 `wip`", "`TBD later`", "`TODO: run the matrix`", "**`TBD later`**", "`TBD.`", "`TODO.`", "`TBD...`", "`wip/`", "`TBD-`", "INV-3: `TBD.`", "none<br>TBD", "INV-3 held<br/>TODO", "`TBD-later`", "`TODO-verify`"]) {
      expect([said, checkPrBody(body("T1", PROVEN).replace("Invariants: none touched.", `Invariants: ${said}`), T0)]).toEqual([
        said,
        ['From T1 up, fill the "Invariants:" line below the table (none or nothing, when so).'],
      ]);
    }
    for (const name of ["`does_not_run_twice`", "`todo.md` and `docs/wip/`"]) {
      expect(checkPrBody(body("T1", PROVEN).replace("Invariants: none touched.", `Invariants: none, see ${name}`), T0)).toEqual([]);
    }
    expect(checkPrBody(body("T1", PROVEN).replace("Dismissed: none.", "Dismissed: `a.ts` WIP"), T0)).toEqual([
      'From T1 up, fill the "Dismissed:" line below the table (none or nothing, when so).',
    ]);
    // A line that is only a code span is read as what it says, as a proof cell is (review of #1132).
    for (const line of ["Invariants: `TBD`", "Invariants: `wip`"]) {
      expect(checkPrBody(body("T1", PROVEN).replace("Invariants: none touched.", line), T0)).toEqual([
        'From T1 up, fill the "Invariants:" line below the table (none or nothing, when so).',
      ]);
    }
    // A code span shows an entity as typed, so it is text, in a proof cell as on a label line (review of #1132).
    expect(checkPrBody(body("T1", "| Saves | `&nbsp;` |"), T0)).toEqual([]);
    // An escaped entity shows as typed text (review of #1132).
    expect(checkPrBody(body("T1", "| Saves | `a.test.ts` &amp;nbsp; |"), T0)).toEqual([]);
    expect(checkPrBody(body("T1", "| Saves | &amp;nbsp; |"), T0)).toEqual([]);
    // A cell of tags, an empty link, or invisible characters alone shows nothing (review of #1132).
    for (const proof of ["<b></b>", "<img src=a><img src=b>", "[](https://e.com)", "[&nbsp;](x)", "&#x3164;", "\u3164", "&#8203;"]) {
      expect(checkPrBody(body("T1", `| Saves | ${proof} |`), T0)).toEqual(['A row needs both a claim and a proof: "Saves".']);
    }
    expect(checkPrBody(body("T1", PROVEN).replace("Not reached: nothing.", "Not reached: `&nbsp;` in the menu label"), T0)).toEqual([]);
    expect(checkPrBody(body("T1", PROVEN).replace("Not reached: nothing.", "Not reached: `&nbsp;`"), T0)).toEqual([]);
  });

  it("reads a bare backtick on a label line as nothing, and an autolink as text", () => {
    expect(checkPrBody(body("T1", PROVEN).replace("Not reached: nothing.", "Not reached: `"), T0)).toEqual([
      'From T1 up, fill the "Not reached:" line below the table (none or nothing, when so).',
    ]);
    const linked = body("T1", PROVEN).replace("Not reached: nothing.", "Not reached: <https://example.com/run/1>");
    expect(checkPrBody(linked, T0)).toEqual([]);
  });

  it("takes the claims table by a column headed Claim, not one whose heading only holds the word", () => {
    const disclaimer = "| Disclaimer | Note |\n| --- | --- |\n| none | applies |\n\n";
    const both = body("T1", "| Saves | unproven |").replace("| Claim | Proof |", `${disclaimer}| Claim | Proof |`);
    expect(checkPrBody(both, T0)).toEqual(['Not proven yet: "Saves". Prove it, or descope it as the rules say.']);
    // With no claims column, a table with a Proof column is read, not the first table (review of #1132).
    const disclaimed = body("T1", PROVEN).replace(
      "| Claim | Proof |\n| --- | --- |\n" + PROVEN,
      "| Foo | Bar |\n| --- | --- |\n| x | y |\n\n| Disclaimer | Proof |\n| --- | --- |\n| A | TBD |",
    );
    expect(checkPrBody(disclaimed, T0)).toEqual(['Not proven yet: "A". Prove it, or descope it as the rules say.']);
    // Nor a claims column headed in other words or in markup, after another table (review of #1132).
    const note = "| Note | Detail |\n| --- | --- |\n| a | b |\n\n";
    for (const header of ["Acceptance criterion", "**Claim**", "`Claim`", "Acceptance criteria", "Claimed behavior", "Reclaimed"]) {
      const titled = body("T1", "| Saves | TBD |").replace("| Claim | Proof |", `${note}| ${header} | Proof |`);
      expect([header, checkPrBody(titled, T0)]).toEqual([header, ['Not proven yet: "Saves". Prove it, or descope it as the rules say.']]);
    }
  });

  // Only the first claims table was read, so a second one could hold TBD (review of #1132).
  it("reads every claims table in the section", () => {
    // A row padded by a vertical tab or form feed is still a row to GitHub (review of #1132).
    const decoy = "\n\n| Claim | Proof |\n| --- | --- |\n" + PROVEN;
    for (const pad of ["\v", "\f"]) {
      const padded = body("T1", "| Real | TBD |").replace("| --- | --- |", `| --- | --- |${pad}`) + decoy;
      expect(checkPrBody(padded.replace("\n\n## Testing\n", "").concat(""), T0)).toContain('Not proven yet: "Real". Prove it, or descope it as the rules say.');
    }
    // A line of a no-break space or vertical tab inside a table is an empty row, not its end.
    for (const gap of ["\u00a0", "\v"]) {
      const gapped = body("T1", `${PROVEN}\n${gap}\n| Real | TBD |`);
      expect(checkPrBody(gapped, T0)).toContain('Not proven yet: "Real". Prove it, or descope it as the rules say.');
    }
    // With no claims column at all, every table is read.
    const unheaded = body("T1", PROVEN).replace("| Claim | Proof |\n| --- | --- |\n" + PROVEN, "| What | Result |\n|---|---|\n| Real | TBD |\n\n| Note | Evidence |\n|---|---|\n| Note | `a.test.ts` x |");
    expect(checkPrBody(unheaded, T0)).toEqual(['Not proven yet: "Real". Prove it, or descope it as the rules say.']);
    const second = body("T1", PROVEN).replace("\n\n## Testing", "\n\n| Claim | Proof |\n| --- | --- |\n| Deletes | TBD |\n\n## Testing");
    expect(checkPrBody(second, T0)).toEqual(['Not proven yet: "Deletes". Prove it, or descope it as the rules say.']);
    // A table headed mid-word is read beside one headed by the word (review of #1132).
    const sub = body("T1", PROVEN).replace("| Claim | Proof |", "| Subclaim | Proof |\n| --- | --- |\n| Reads | TBD |\n\n| Claim | Proof |");
    expect(checkPrBody(sub, T0)).toEqual(['Not proven yet: "Reads". Prove it, or descope it as the rules say.']);
    // A row that looks like a table's start is still the body of the table it sits in.
    const stacked = body("T1", "| Saves | TBD |\n|claim|\n|-|");
    expect(checkPrBody(stacked, T0)).toEqual(['Not proven yet: "Saves". Prove it, or descope it as the rules say.', 'A row needs both a claim and a proof: "claim".', 'A row needs both a claim and a proof: "-".']);
  });

  // GitHub allows only spaces and tabs around a row, so a no-break space makes no table (review of #1132).
  it("makes no table of a delimiter row led by a no-break space", () => {
    const nbsp = body("T1", PROVEN).replace("| --- | --- |", "\u00a0| --- | --- |");
    expect(checkPrBody(nbsp, T0)).toEqual(["From T1 up, the Verification table lists each claim with its proof."]);
  });

  // Only the first Tier line was read, so a quoted one could shadow it (review of #1132).
  it("takes the highest tier any line declares", () => {
    // And refuses any line declaring less than the diff, which a reader would see first (review of #1132).
    expect(checkPrBody(body("T2", PROVEN).replace("Tier: T2", "Tier: T0\n\nTier: T2"), T2)[0]).toBe("Declared T0, but the diff is T2:");
    const shadowed = "## Verification\n\n> Tier: T0\nTier: T2\n";
    expect(checkPrBody(shadowed, T0)).toEqual(["From T1 up, the Verification table lists each claim with its proof.", ...BELOW_LABELS.map((label) => `From T1 up, fill the "${label}:" line below the table (none or nothing, when so).`)]);
  });

  // An indented code block, by tab or by four spaces, is code on GitHub, not a table (review of #1132).
  it("never takes an indented code block as the claims table", () => {
    for (const indent of ["\t", "    ", "  \t"]) {
      const code = ["| Claim | Proof |", "| --- | --- |", '| X | `a.test.ts` "x" |'].map((line) => indent + line).join("\n");
      const hidden = body("T1", "| Saves | TBD |").replace("| Claim | Proof |", `${code}\n\n| Claim | Proof |`);
      expect(checkPrBody(hidden, T0)).toEqual(['Not proven yet: "Saves". Prove it, or descope it as the rules say.']);
    }
  });

  // Only the first line with a label was read, so a later one could say TBD (review of #1132).
  it("reads every line with a label, not only the first", () => {
    for (const later of ["Invariants: TBD", "- Invariants: <counterexample>", "Invariants:", "> Invariants: TBD", "  Invariants: TBD", "*Invariants:* TBD", "__Invariants:__ TBD"]) {
      const twice = body("T1", PROVEN).replace("Invariants: none touched.", `1. Invariants: none touched.\n${later}`);
      expect([later, checkPrBody(twice, T0)]).toEqual([
        later,
        ['From T1 up, fill the "Invariants:" line below the table (none or nothing, when so).'],
      ]);
    }
  });

  // A label in a code block inside a blockquote is code, not a label (review of #1132).
  it("reads no label from a blockquote's code block", () => {
    const coded = body("T1", PROVEN).replace("Invariants: none touched.", ">     Invariants: held");
    expect(checkPrBody(coded, T0)).toEqual(['From T1 up, fill the "Invariants:" line below the table (none or nothing, when so).']);
  });

  it("reads a numbered label line as a bulleted one", () => {
    const numbered = body("T1", PROVEN).replace(BELOW, "1. Invariants: none touched.\n2) Dismissed: none.\n3. Not reached: nothing.");
    expect(checkPrBody(numbered, T0)).toEqual([]);
    expect(checkPrBody(body("T1", PROVEN).replace("Tier: T1", "1. Tier: T1"), T0)).toEqual([]);
  });

  it("refuses a future or hyphenated promise as proof", () => {
    // A no-break space between the words is still a space (review of #1132).
    for (const proof of ["will be verified", "will be tested after merge", "not-yet run", "Not-yet verified", "will be checked", "will get confirmed", "not been run", "not&nbsp;run", "will&#160;be&#160;verified", "to be checked", "to be confirmed", "not\u2013yet run", "will soon be verified", "will be manually verified", "awaiting verification", "verification pending", "T&#8203;BD", "TB&#173;D", "T<b></b>BD", "W\u200bIP", "ran it<br>not yet run", "ran it<br>TBD", "unit test<br>will verify on CI", "ran it</p>TBD"]) {
      expect(checkPrBody(body("T1", `| Saves | ${proof} |`), T0)).toEqual([
        'Not proven yet: "Saves". Prove it, or descope it as the rules say.',
      ]);
    }
  });

  // A proof that says what the code will do is still a proof (review of #1132).
  it("passes a proof that describes what the code will do", () => {
    expect(checkPrBody(body("T1", '| Saves once | `x.test.ts` "saves" asserts the save will run once |'), T0)).toEqual([]);
    expect(checkPrBody(body("T1", "| Provides | `x.test.ts` asserts it will provide the path |"), T0)).toEqual([]);
  });

  it("checks the longest description GitHub accepts in linear time", () => {
    for (const row of ["|-", "| -", "|-\t"]) {
      const padding = (row.endsWith("\t") ? "\t" : " ").repeat(65_536);
      const long = `## Verification\n\nTier: T1\n\n| a | b |\n${row}${padding}x\n`;
      const started = performance.now();
      checkPrBody(long, T0);
      expect(performance.now() - started).toBeLessThan(500);
    }
    // Nor a line of quotes that never close, in prose or in a proof cell (review of #1132).
    for (const quotes of ["\u201c".repeat(65_536), '"'.repeat(65_535)]) {
      for (const long of [body("T1", PROVEN).replace("Saves a rename.", quotes), body("T1", `| Saves | ${quotes} |`)]) {
        const started = performance.now();
        checkPrBody(long, T0);
        expect(performance.now() - started).toBeLessThan(500);
      }
    }
    // Nor a run of blockquote markers before a label (review of #1132).
    for (const quoted of [">\n".repeat(32_768), "> \n".repeat(21_845)]) {
      const started = performance.now();
      checkPrBody(`## Verification\n\n${quoted}`, T0);
      expect(performance.now() - started).toBeLessThan(500);
    }
    // Nor long padding of any kind, nor a heading's trailing run of spaces or hashes (review of #1132).
    for (const pad of ["\u00a0", "\u3000", "\v", "\f", " "]) {
      for (const line of [`x|${pad.repeat(65_000)}y`, `| a |${pad.repeat(65_000)}b |`, `|-${pad.repeat(65_000)}-|`]) {
        const started = performance.now();
        checkPrBody(`## Verification\n\nTier: T1\n\n| a | b |\n${line}\n`, T0);
        expect([JSON.stringify(pad), performance.now() - started < 500]).toEqual([JSON.stringify(pad), true]);
      }
    }
    for (const title of [`# a${" ".repeat(65_500)}x`, `# ${"#".repeat(65_000)}x`, `## Summary #${"#".repeat(65_000)} x`]) {
      const heading = performance.now();
      checkPrBody(`${title}\n## Verification\n`, T0);
      expect(performance.now() - heading).toBeLessThan(500);
    }
    // Nor a line of backticks that looks like a fence's start (review of #1132).
    const fenceTimed = performance.now();
    checkPrBody(`${"`".repeat(65_534)}x\`\n`, T0);
    expect(performance.now() - fenceTimed).toBeLessThan(500);
    // Nor comments before code spans that do close (review of #1132).
    const closing = `## Verification\n\nTier: T1\n\n${"<!---->".repeat(4_213)}\`x${"\`\`x".repeat(11_900)}\`\n`;
    const closingTimed = performance.now();
    checkPrBody(closing, T0);
    expect(performance.now() - closingTimed).toBeLessThan(500);
    // Nor comments before a run of backticks that never closes (review of #1132).
    const commented = `## Verification\n\nx ${"<!---->".repeat(4_600)}\`\`${"` ".repeat(20_000)}\n`;
    const commentTimed = performance.now();
    checkPrBody(commented, T0);
    expect(performance.now() - commentTimed).toBeLessThan(500);
    // Nor a stack of rows that each look like a table's start (review of #1132).
    const stack = body("T1", PROVEN).replace("\n\n## Testing", `\n${"|claim|\n|-|\n".repeat(5_400)}\n## Testing`);
    const stackTimed = performance.now();
    checkPrBody(stack, T0);
    expect(performance.now() - stackTimed).toBeLessThan(500);
    // Nor a proof cell of backticks (review of #1132).
    const ticks = body("T1", `| Saves | ${"`".repeat(65_530)}x |`);
    const timed = performance.now();
    checkPrBody(ticks, T0);
    expect(performance.now() - timed).toBeLessThan(500);
    // Nor a label line of backticks (review of #1132).
    for (const line of ["`".repeat(65_536), "` ".repeat(32_768)]) {
      const started = performance.now();
      checkPrBody(body("T1", PROVEN).replace("Not reached: nothing.", `Not reached: ${line}`), T0);
      expect(performance.now() - started).toBeLessThan(500);
    }
  });

  it("reads fences, comments and sections as GitHub does", () => {
    const at = (text) => checkPrBody(`${text}\n\n## Verification\n\nTier: T0\n`, T0);
    // A closing phrase inside a tilde fence, a longer fence or a comment is not read.
    expect(at("~~~\nclosing #12\n~~~")).toEqual([]);
    expect(at("````md\n```\nclosing #12\n```\n````")).toEqual([]);
    expect(at("<!-- closing #12 -->")).toEqual([]);
    expect(at("Text <!-- closing #12 --> and more.")).toEqual([]);
    // The section ends at a heading above its level.
    const higher = "### Verification\n\nTier: T0\n\n## Notes\n\nTier: T2\n";
    expect(checkPrBody(higher, T2)).toContain("Declared T0, but the diff is T2:");
  });
});

describe("PR description proof check, run as a command", () => {
  const passing = body("T2", PROVEN);
  const run = (script, text) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "pr-body-"));
    try {
      const file = path.join(dir, "body.md");
      writeFileSync(file, text);
      let target = script;
      if (script === "link") {
        target = path.join(dir, "check.mjs");
        symlinkSync(SCRIPT, target);
      }
      return spawnSync(process.execPath, [target, file, "--base", "HEAD"], { cwd: import.meta.dirname, encoding: "utf8" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it("exits 0 on a proven description and 1 on one with problems", () => {
    expect(run(SCRIPT, passing)).toMatchObject({ status: 0 });
    // A body it cannot read fails too (review of #1132).
    const missing = spawnSync(process.execPath, [SCRIPT, "/no/such/body.md", "--base", "HEAD"], { cwd: import.meta.dirname });
    expect(missing.status).not.toBe(0);
    expect(spawnSync(process.execPath, [SCRIPT], { cwd: import.meta.dirname }).status).not.toBe(0);
    const failing = run(SCRIPT, "## Summary\n\nNo verification.\n");
    expect(failing.status).toBe(1);
    expect(failing.stderr).toContain("Declare the tier");
    // Each run reads git for every uncommitted file, which is slow while a large merge is being committed.
  }, 30_000);

  // Run with --preserve-symlinks-main, the module keeps the link's path (review of #1132).
  it.skipIf(process.platform === "win32")("checks the description when Node keeps a symlink's path", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "pr-body-"));
    try {
      const file = path.join(dir, "body.md");
      writeFileSync(file, "## Summary\n\nNo verification.\n");
      const link = path.join(dir, "check.mjs");
      symlinkSync(SCRIPT, link);
      const run = spawnSync(process.execPath, ["--preserve-symlinks", "--preserve-symlinks-main", link, file, "--base", "HEAD"], {
        cwd: import.meta.dirname,
        encoding: "utf8",
      });
      expect(run.status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Through a symlink, the main-module guard never matched, so nothing was checked and it exited 0 (review of #1130).
  it.skipIf(process.platform === "win32")("checks the description when run through a symlink", () => {
    const failing = run("link", "## Summary\n\nNo verification.\n");
    expect(failing.status).toBe(1);
    expect(failing.stderr).toContain("Declare the tier");
  });
});
