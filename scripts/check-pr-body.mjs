#!/usr/bin/env node
// CI's proof check on a pull request's description (.claude/rules/verification.md):
// it declares a tier no lower than the one its diff earns, from T1 up its
// Verification table gives every claim a proof, and it uses no closing word
// GitHub ignores. It reads only the description and git, so the same input
// always gets the same verdict.
//
// Usage: node scripts/check-pr-body.mjs <body-file> [--base <ref>]

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { baseOption, riskTier } from "./risk-tier.mjs";

// A backtick fence's info string cannot hold a backtick, or it is not a fence.
const FENCE = /^ {0,3}(?:(`{3,})(?!.*`)|(~{3,}))/;
const NOT_PROVEN =
  /\b(unproven|unproved|unverified|untested|refuted|todo|to-do|to\s+do(?!\s+[a-z])|tbd|tba|tbc|wip|not\s+(yet|proven|verified|tested|run|reached|done|applicable)|to\s+be\s+(verified|proven|tested|run|done)|will\s+(verify|prove|test))\b|\bn\s*\/\s*a\b/i;
// A cell that says only this, however it is quoted or punctuated, or only a
// `<placeholder>`, which GitHub shows as nothing.
const NOTHING = /^[^\p{L}\p{N}]*(none(\s+yet)?|pending(\s+\p{L}+)?|no\s+proof)[^\p{L}\p{N}]*$|^<[^>]*>$/iu;
// A template's `<claim, as written>` or `"<test name>"` left in: GitHub drops it as a tag.
const PLACEHOLDER = /<[a-z]+[ ,][^<>=]*>/i;
// What the proof says below its table, from T1 up (.claude/rules/verification.md).
const BELOW_TABLE = ["Invariants", "Dismissed", "Not reached"];
const WORD = /[\p{L}\p{N}]/u;
const DELIMITER_ROW = /^ {0,3}\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** The index just past the code span whose opening backticks start at `at`, or -1 when the line never closes it. */
function codeSpanEnd(line, at) {
  const run = line.slice(at).match(/^`+/)[0];
  const rest = line.slice(at + run.length);
  for (const close of rest.matchAll(/`+/g)) {
    if (close[0].length === run.length) return at + run.length + close.index + run.length;
  }
  return -1;
}

/** `line` without its code spans, each replaced by a space. */
function withoutCodeSpans(line) {
  let kept = "";
  let at = 0;
  let from = 0;
  for (let tick = line.indexOf("`"); tick !== -1; tick = line.indexOf("`", from)) {
    const end = codeSpanEnd(line, tick);
    if (end === -1) {
      from = tick + line.slice(tick).match(/^`+/)[0].length;
      continue;
    }
    kept += `${line.slice(at, tick)} `;
    at = end;
    from = end;
  }
  return kept + line.slice(at);
}

/**
 * One line's text outside HTML comments, and whether a comment is still open at
 * its end. A comment opening a line is an HTML block, which an unclosed one
 * extends to the end of the description. Mid-line, this hides a comment that
 * closes on the line; GitHub also hides one closing on a later line of the same
 * paragraph, which this leaves visible. A `<!--` in a code span is text.
 */
function uncommented(line, inComment) {
  let text = "";
  let at = 0;
  const opensBlock = !inComment && /^ {0,3}<!--/.test(line);
  if (inComment || opensBlock) {
    // `<!-->` and `<!--->` are whole comments, so the close may overlap the opening.
    const close = line.indexOf("-->", opensBlock ? line.indexOf("<!--") + 2 : 0);
    if (close === -1) return { text, inComment: true };
    at = close + 3;
  }
  while (at < line.length) {
    const tick = line.indexOf("`", at);
    const open = line.indexOf("<!--", at);
    const spanEnd = tick === -1 ? -1 : codeSpanEnd(line, tick);
    if (spanEnd !== -1 && (open === -1 || tick < open)) {
      text += line.slice(at, spanEnd);
      at = spanEnd;
      continue;
    }
    const close = open === -1 ? -1 : line.indexOf("-->", open + 2);
    if (close === -1) return { text: text + line.slice(at), inComment: false };
    text += line.slice(at, open);
    at = close + 3;
  }
  return { text, inComment: false };
}

/** The prose GitHub renders from `body`: no HTML comments and no fenced code. */
function visibleText(body) {
  const kept = [];
  let fence = "";
  let inComment = false;
  for (const line of body.split(/\r?\n/)) {
    if (fence) {
      // Only a bare run of the same character, at least as long, closes a fence.
      const close = line.match(/^ {0,3}(`{3,}|~{3,})\s*$/)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = "";
      continue;
    }
    const match = inComment ? null : line.match(FENCE);
    const opening = match ? (match[1] ?? match[2]) : undefined;
    if (opening) {
      fence = opening;
      continue;
    }
    const visible = uncommented(line, inComment);
    inComment = visible.inComment;
    kept.push(visible.text);
  }
  return kept.join("\n");
}

/** `text` without its code spans and the quoted strings on each line, which name things rather than say them. */
function unquoted(text) {
  return text
    .split("\n")
    .map((line) => withoutCodeSpans(line).replace(/"[^"]*"|\u201c[^\u201d]*\u201d/g, " "))
    .join("\n");
}

/** A table row's trimmed cells; an escaped `\|` stays in its cell. */
function cells(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
}

/**
 * Each body row of the section's claims table (its first GFM table, a line with
 * a pipe then a delimiter row, with a column headed Claim or Criterion, else its
 * first table), up to the first blank line, as its claim and proof: the
 * columns headed Claim (or Criterion) and Proof (or Evidence), else the first
 * column headed by a word and the one after it. `filled` is whether any of its
 * cells holds anything.
 */
function proofRows(section) {
  const lines = section.split("\n");
  // GitHub makes a table only when the header has as many cells as the delimiter row.
  const tables = lines
    .map((line, at) => at)
    .filter(
      (at) =>
        at > 0 &&
        lines[at].includes("|") &&
        DELIMITER_ROW.test(lines[at]) &&
        lines[at - 1].includes("|") &&
        cells(lines[at - 1]).length === cells(lines[at]).length,
    );
  if (tables.length === 0) return [];
  const claims = tables.find((at) => /claim|criteri/i.test(lines[at - 1]));
  const delimiter = claims ?? tables[0];
  const header = cells(lines[delimiter - 1]).map((cell) => cell.toLowerCase());
  const headed = (pattern) => header.findIndex((cell) => pattern.test(cell));
  // A "#" column numbers the rows; it holds no claim.
  const claimAt = [headed(/claim|criteri/), headed(WORD), 0].find((at) => at !== -1);
  const proofAt = [headed(/proof|evidence/), claimAt + 1].find((at) => at !== -1 && at !== claimAt);
  const rows = [];
  for (const line of lines.slice(delimiter + 1)) {
    if (!line.trim()) break;
    const row = cells(line);
    rows.push({ claim: row[claimAt] ?? "", proof: row[proofAt] ?? "", filled: row.some(Boolean) });
  }
  return rows;
}

/** The section headed exactly `name`, at any level, up to the next heading at its level or above. */
function section(text, name) {
  const lines = text.split("\n");
  const level = (line) => line.match(/^ {0,3}(#{1,6})\s/)?.[1].length ?? 0;
  const start = lines.findIndex((line) => level(line) > 0 && line.replace(/^ {0,3}#+\s+|\s+#+\s*$/g, "").trim() === name);
  if (start === -1) return "";
  const end = lines.findIndex((line, at) => at > start && level(line) > 0 && level(line) <= level(lines[start]));
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

/** What is wrong with `body` for a diff of tier `computed`; empty when nothing is. */
export function checkPrBody(body, computed) {
  const text = visibleText(body);
  const verification = section(text, "Verification");
  const problems = [];

  for (const [phrase] of unquoted(text).matchAll(/\b(closing|closed\s+out|fixing|resolving)\s+([\w.-]+\/[\w.-]+)?#\d+/gi)) {
    problems.push(`"${phrase}" does not close the issue on merge; write "Closes #N".`);
  }

  // Bold or a list marker around the label still declares it.
  const declared = Number(
    verification.match(/^(?:[-*+]\s+)?(?:\*\*)?Tier(?:\*\*)?:(?:\*\*)?\s*T([0-2])\b/im)?.[1] ?? Number.NaN,
  );
  if (Number.isNaN(declared)) {
    problems.push(`Declare the tier in the Verification section: "Tier: T${computed.tier}".`);
  } else if (declared < computed.tier) {
    const raised = computed.reasons.filter((reason) => reason.tier > declared);
    problems.push(
      `Declared T${declared}, but the diff is T${computed.tier}:`,
      ...raised.map(({ file, tier, why }) => `  T${tier} ${file} (${why})`),
    );
  }

  const tier = Number.isNaN(declared) ? computed.tier : Math.max(declared, computed.tier);
  if (tier === 0) return problems;
  const rows = proofRows(verification).filter((row) => row.filled);
  if (rows.length === 0) {
    problems.push("From T1 up, the Verification table lists each claim with its proof.");
  }
  for (const { claim, proof } of rows) {
    // A cell that is one quote or code span and nothing else is read as what it says. An underscore
    // around a word is a word character to \b, so `_TBD_` hid it (review of #1130); one inside a name
    // such as `does_not_run_twice` stays.
    const said = (/^("[^"]*"|\u201c[^\u201d]*\u201d|`+[^`]*`+)$/.test(proof) ? proof : unquoted(proof)).replace(
      /(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu,
      " ",
    );
    const outsideCode = (cell) => cell.replace(/(`+)[^`]*\1/g, "");
    if (!WORD.test(claim) || !WORD.test(proof) || /^<[^>]*>$/.test(claim)) {
      problems.push(`A row needs both a claim and a proof: "${claim || proof}".`);
    } else if (PLACEHOLDER.test(outsideCode(claim)) || PLACEHOLDER.test(outsideCode(proof))) {
      problems.push(`Fill in the template's placeholder: "${claim}".`);
    } else if (NOT_PROVEN.test(said) || NOTHING.test(proof)) {
      problems.push(`Not proven yet: "${claim}". Prove it, or descope it as the rules say.`);
    }
  }
  for (const label of BELOW_TABLE) {
    // The text after the label, without the bold that closes it: `**Invariants:**` alone says nothing.
    const after = verification.match(new RegExp(`^(?:[-*+]\\s+)?(?:\\*\\*)?${label}(?:\\*\\*)?:(.*)$`, "im"))?.[1];
    const said = after?.replace(/[*_]/g, "").trim();
    // What GitHub shows: a code span is text, a `<tag>` is nothing. Read token by token, a tag whole, so
    // nothing is stripped and nothing backtracks (CodeQL on #1130).
    const shows = [...(said ?? "").matchAll(/<\/?[a-z][^<>]*>|[\p{L}\p{N}`]/giu)].some(([token]) => !token.startsWith("<"));
    if (!said || !shows || PLACEHOLDER.test(withoutCodeSpans(said)) || /\b(tbd|tba|tbc|todo|wip)\b/i.test(said)) {
      problems.push(`From T1 up, fill the "${label}:" line below the table (none or nothing, when so).`);
    }
  }
  return problems;
}

function main([file, ...args]) {
  const computed = riskTier(baseOption(args));
  const problems = checkPrBody(readFileSync(file, "utf8"), computed);
  if (problems.length === 0) {
    console.log(`Proof check passed (diff is T${computed.tier}).`);
    return;
  }
  console.error(problems.join("\n"));
  console.error("See .claude/rules/verification.md.");
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
