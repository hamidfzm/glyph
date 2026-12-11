#!/usr/bin/env node
// CI's proof check on a pull request's description (.claude/rules/verification.md):
// it declares a tier no lower than the one its diff earns, from T1 up its
// Verification table gives every claim a proof, and it uses no closing word
// GitHub ignores. It reads only the description and git, so the same input
// always gets the same verdict.
//
// Usage: node scripts/check-pr-body.mjs <body-file> [--base <ref>]

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { baseOption, riskTier } from "./risk-tier.mjs";

/**
 * The run that opens a fence on `line`, if it opens one. A backtick fence's info string cannot hold a backtick, or
 * it is not a fence; that is checked after the run, not by a lookahead, which backtracks on a long run.
 */
function fenceOpening(line) {
  const run = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
  if (!run) return undefined;
  if (run[0] === "`" && line.slice(line.indexOf(run) + run.length).includes("`")) return undefined;
  return run;
}
const NOT_PROVEN =
  /\b(unproven|unproved|unverified|untested|refuted|todo|to-do|to\s+do(?!\s+[a-z])|tbd|tba|tbc|wip|not[\s\u2010-\u2015-]+(been\s+)?(yet|proven|verified|tested|run|reached|done|applicable)|to\s+be\s+(verified|proven|tested|run|done|checked|confirmed)|will\s+(\w+\s+)?(be|get)\s+(\w+\s+)?(verified|proven|tested|run|done|checked|confirmed)|awaiting\s+(verification|review|a\s+run)|verification\s+pending|will\s+(verify|prove|test|check|confirm))\b|\bn\s*\/\s*a\b/i;
// A cell that says only this, however it is quoted or punctuated, or only a
// `<placeholder>`, which GitHub shows as nothing.
const NOTHING = /^[^\p{L}\p{N}]*(none(\s+yet)?|pending(\s+\p{L}+)?|no\s+proof)[^\p{L}\p{N}]*$|^<[^>]*>$/iu;
// A template's `<claim, as written>` or `"<test name>"` left in: GitHub drops it as a tag.
const PLACEHOLDER = /<[a-z]+[ ,][^<>=]*>/i;
// What the proof says below its table, from T1 up (.claude/rules/verification.md).
const BELOW_TABLE = ["Invariants", "Dismissed", "Not reached"];
const WORD = /[\p{L}\p{N}]/u;
// What GitHub shows for a named entity a proof would use or one that renders blank; `<` and `>` as look-alikes,
// so a decoded `&lt;b&gt;` is not read as a tag. Any other name stays as typed, so `&TBD;` still says TBD, but
// counts as no word, since GitHub may show it blank (`&ThinSpace;`).
const NAMED = {
  nbsp: " ",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  hairsp: " ",
  nonbreakingspace: " ",
  zerowidthspace: "",
  zwj: "",
  zwnj: "",
  shy: "",
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "\u2039",
  gt: "\u203a",
};
const ENTITY = new RegExp(String.raw`&(?:#(\d{1,7})|#x([\da-f]{1,6})|(${Object.keys(NAMED).join("|")}));`, "gi");
// A blockquote or list marker, bulleted or numbered, then bold, around a label still declares it. Each stays on
// its line, so a run of `>` lines cannot make the match backtrack across them.
// After `>`, a tab or up to four spaces: five open a code block. One way to match each, so none backtracks.
const LABEL_PREFIX = String.raw` {0,3}(?:>(?:\t| {0,4}))*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?[*_]{0,2}`;
// A header cell naming the claim column in any words or markup ("Claimed behavior"), but not a "Disclaimer" column.
const CLAIM_HEADER = /(^|[^\p{L}])(claim|criteri)/iu;
// Failing that, one holding the word mid-word ("Reclaimed"), still not "Disclaimer".
const CLAIM_INSIDE = /(?<!dis)(claim|criteri)/iu;
// Four columns of indent, by spaces or a tab, make an indented code block, never a table.
const INDENTED_CODE = /^(?: {0,3}\t| {4})/;

// GitHub pads a row with spaces, tabs, vertical tabs and form feeds; any other space is content.
const PADDING = " \t\v\f";
// Only spaces and tabs make a blank line, which ends a table; a line of a no-break space or `\v` is a row.
const blankLine = (line) => /^[ \t]*$/.test(line);

/** Whether `line` is padded only by what GitHub allows around a table row; scanned from both ends, so linear. */
function paddedAsRow(line) {
  let start = 0;
  while (PADDING.includes(line[start])) start++;
  let end = line.length - 1;
  while (end >= start && (PADDING.includes(line[end]))) end--;
  return end < start || (!/\s/.test(line[start]) && !/\s/.test(line[end]));
}

/** Whether `line` is a GFM delimiter row, read cell by cell so a long line costs linear time. */
function isDelimiterRow(line) {
  if (INDENTED_CODE.test(line) || !paddedAsRow(line) || !line.includes("-")) return false;
  return cells(line).every((cell) => /^:?-+:?$/.test(cell));
}

/** `text` with each entity GitHub might show blank removed: what is left is a word only if GitHub shows one. */
// Tags are left for the callers' tokenizer, which reads a `<placeholder>` as one.
// Unknown names go before decoding, so an escaped one (`&amp;nbsp;`) shows as the text it is.
const wordsShown = (text) =>
  entitiesShown(text.replace(/&([a-z][a-z\d]*);/gi, (entity, name) => (Object.hasOwn(NAMED, name.toLowerCase()) ? entity : "")))
    .replace(INVISIBLE, "")
    .replace(/\[([^[\]]*)\]\([^()\s]*\)/g, "$1");

// Characters GitHub draws as nothing: format characters (zero-width spaces, soft hyphens) and Hangul fillers.
const INVISIBLE = /[\p{Cf}\u115f\u1160\u3164\uffa0]/gu;

/**
 * `text` as GitHub shows it in prose: entities decoded, invisible characters and link targets dropped, and each
 * tag without attributes (`<b>`, `<br>`) replaced by `tagAs`. A word check reads both a space, since `<br>` breaks
 * the line, and nothing, since `T<b></b>BD` shows TBD. Each pattern stops at the next bracket, so none backtracks.
 */
function shownText(text, tagAs = " ") {
  return entitiesShown(text)
    .replace(INVISIBLE, "")
    .replace(/<\/?[a-z][a-z\d-]*\s*\/?>/gi, tagAs)
    .replace(/\[([^[\]]*)\]\([^()\s]*\)/g, "$1");
}

/** `text` with each entity as the character GitHub shows for it, and a no-break space as a space. */
function entitiesShown(text) {
  return text.replace(ENTITY, (_, decimal, hex, name) => {
    if (name !== undefined) return NAMED[name.toLowerCase()];
    const point = decimal ? Number(decimal) : Number.parseInt(hex, 16);
    if (point === 0xa0) return " ";
    // As look-alikes, like the named ones, so `&#60;b&#62;` shows as text, not a tag.
    if (point === 60 || point === 62) return point === 60 ? NAMED.lt : NAMED.gt;
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "\ufffd";
  });
}

/** How many backticks start at `at`. */
function runLength(line, at) {
  let length = 0;
  while (line[at + length] === "`") length++;
  return length;
}

/**
 * The index just past the code span whose opening backticks start at `at`, or -1 when the line never closes it.
 * `unclosed` holds the run lengths found to have no close past an earlier point of the same line, which none past
 * a later point has either, so a scan of one line rereads it at most once per length.
 */
function codeSpanEnd(line, at, unclosed = new Set()) {
  const run = runLength(line, at);
  if (unclosed.has(run)) return -1;
  for (let close = line.indexOf("`", at + run); close !== -1; ) {
    const length = runLength(line, close);
    if (length === run) return close + run;
    close = line.indexOf("`", close + length);
  }
  unclosed.add(run);
  return -1;
}

/** The text inside `line`'s code spans, found by the same scan as `withoutCodeSpans`. */
function codeSpanText(line) {
  return codeSpans(line).join(" ");
}

/** The text inside each of `line`'s code spans. */
function codeSpans(line) {
  const texts = [];
  const unclosed = new Set();
  let from = 0;
  for (let tick = line.indexOf("`"); tick !== -1; tick = line.indexOf("`", from)) {
    const run = runLength(line, tick);
    const end = codeSpanEnd(line, tick, unclosed);
    if (end === -1) {
      from = tick + run;
      continue;
    }
    texts.push(line.slice(tick + run, end - run));
    from = end;
  }
  return texts;
}

/** `line` without its code spans, each replaced by a space. */
function withoutCodeSpans(line) {
  const unclosed = new Set();
  let kept = "";
  let at = 0;
  let from = 0;
  for (let tick = line.indexOf("`"); tick !== -1; tick = line.indexOf("`", from)) {
    const end = codeSpanEnd(line, tick, unclosed);
    if (end === -1) {
      from = tick + runLength(line, tick);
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
  const ends = new Map();
  const unclosed = new Set();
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
    // Each span's end is found once, however many comments come before it.
    if (tick !== -1 && !ends.has(tick)) ends.set(tick, codeSpanEnd(line, tick, unclosed));
    const spanEnd = tick === -1 ? -1 : ends.get(tick);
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
    const opening = inComment ? undefined : fenceOpening(line);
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

const CLOSING_QUOTE = { '"': '"', "\u201c": "\u201d" };

/** `line` without its quoted strings, each replaced by a space; a quote that never closes is text. Linear in the line. */
function withoutQuotes(line) {
  let kept = "";
  let at = 0;
  const unclosed = new Set();
  for (let open = 0; open < line.length; open++) {
    const close = CLOSING_QUOTE[line[open]];
    if (!close || open < at || unclosed.has(close)) continue;
    const end = line.indexOf(close, open + 1);
    // No close after this quote means none after a later one either.
    if (end === -1) {
      unclosed.add(close);
      continue;
    }
    kept += `${line.slice(at, open)} `;
    at = end + 1;
    open = end;
  }
  return kept + line.slice(at);
}

/** `text` without its code spans and the quoted strings on each line, which name things rather than say them. */
function unquoted(text) {
  return text
    .split("\n")
    .map((line) => withoutQuotes(withoutCodeSpans(line)))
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
 * Each body row of the section's claims tables (every GFM table, a line with a
 * pipe then a delimiter row, with a column naming a claim or criterion; else
 * every table), up to the first blank line, as its claim and proof: the
 * columns headed Claim (or Criterion) and Proof (or Evidence), else the first
 * column headed by a word and the one after it. A table start inside another table's body is that table's row.
 * `filled` is whether any of its cells holds anything.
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
        isDelimiterRow(lines[at]) &&
        lines[at - 1].includes("|") &&
        !INDENTED_CODE.test(lines[at - 1]) &&
        paddedAsRow(lines[at - 1]) &&
        cells(lines[at - 1]).length === cells(lines[at]).length,
    );
  // A row that looks like a table's start is a body row of the table it sits in, so each line is read once.
  const own = [];
  let bodyEnd = 0;
  for (const delimiter of tables) {
    if (delimiter - 1 < bodyEnd) continue;
    own.push(delimiter);
    bodyEnd = delimiter + 1;
    while (bodyEnd < lines.length && !blankLine(lines[bodyEnd])) bodyEnd++;
  }
  if (own.length === 0) return [];
  const headedBy = (pattern) => own.filter((at) => cells(lines[at - 1]).some((cell) => pattern.test(cell)));
  // The tables with a claims column; with none, every table, so a later one cannot hide behind an earlier one.
  const claimTables = headedBy(CLAIM_INSIDE).length > 0 ? headedBy(CLAIM_INSIDE) : own;
  return claimTables.flatMap((delimiter) => tableRows(lines, delimiter));
}

/** The claim and proof of each body row of the table whose delimiter row is line `delimiter`. */
function tableRows(lines, delimiter) {
  const header = cells(lines[delimiter - 1]).map((cell) => cell.toLowerCase());
  const headed = (pattern) => header.findIndex((cell) => pattern.test(cell));
  // A "#" column numbers the rows; it holds no claim.
  const claimAt = [headed(CLAIM_HEADER), headed(CLAIM_INSIDE), headed(WORD), 0].find((at) => at !== -1);
  const proofAt = [headed(/proof|evidence/), claimAt + 1].find((at) => at !== -1 && at !== claimAt);
  const rows = [];
  for (let at = delimiter + 1; at < lines.length && !blankLine(lines[at]); at++) {
    const row = cells(lines[at]);
    rows.push({ claim: row[claimAt] ?? "", proof: row[proofAt] ?? "", filled: row.some(Boolean) });
  }
  return rows;
}

/** A heading line's text: without its opening `#`s and a closing run of them, found without backtracking. */
function headingText(line) {
  const text = line.replace(/^ {0,3}#+\s+/, "").trimEnd();
  let start = text.length;
  while (start > 0 && text[start - 1] === "#") start--;
  const before = text.slice(0, start);
  return (start < text.length && (before === "" || /\s$/.test(before)) ? before : text).trim();
}

/** The section headed exactly `name`, at any level, up to the next heading at its level or above. */
function section(text, name) {
  const lines = text.split("\n");
  const level = (line) => line.match(/^ {0,3}(#{1,6})\s/)?.[1].length ?? 0;
  const start = lines.findIndex((line) => level(line) > 0 && headingText(line) === name);
  if (start === -1) return "";
  const end = lines.findIndex((line, at) => at > start && level(line) > 0 && level(line) <= level(lines[start]));
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

/** Whether the text after a label says something: not empty, a placeholder or TBD, once GitHub renders it. */
function labelFilled(after) {
  // Without the bold that closes the label: `**Invariants:**` alone says nothing.
  const said = after.replace(/[*_]/g, "").trim();
  // A code span shows an entity as typed; outside one, an entity is what GitHub shows for it.
  const prose = shownText(withoutCodeSpans(said));
  // What GitHub shows: a code span's text, an autolink's address, and no `<tag>`. Read token by token, a
  // tag whole, so nothing is stripped and nothing backtracks (CodeQL on #1130). A lone backtick is no word.
  const showsProse = [...wordsShown(withoutCodeSpans(said)).matchAll(/<\/?[a-z][a-z\d-]*(?:\s[^<>]*)?\/?>|[\p{L}\p{N}]/giu)].some(
    ([token]) => !token.startsWith("<"),
  );
  const shows = showsProse || WORD.test(codeSpanText(said));
  // In a code span the word still says itself, unless it is part of a name such as `src/lib/wip.ts`: joined to a
  // word character directly or through a `.` or `/`, so `TBD.` and `TBD-later` are still the word.
  const unfinished =
    /\b(tbd|tba|tbc|todo|wip)\b/i.test(prose) ||
    /\b(tbd|tba|tbc|todo|wip)\b/i.test(shownText(withoutCodeSpans(said), "")) ||
    codeSpans(said).some((span) => /(?<!\w)(?<!\w[./])(tbd|tba|tbc|todo|wip)(?!\w)(?![./]\w)/i.test(span));
  return Boolean(said) && shows && !PLACEHOLDER.test(prose) && !unfinished;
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
  // Every line that declares one: the lowest must reach the diff's, since a reader may see it first, and the
  // highest sets what is required, so no line can shadow another.
  const tiers = [...verification.matchAll(new RegExp(`^${LABEL_PREFIX}Tier[*_]{0,2}:[*_]{0,2}[ \\t]*T([0-2])\\b`, "gim"))].map(
    ([, tier]) => Number(tier),
  );
  const declared = tiers.length === 0 ? Number.NaN : Math.max(...tiers);
  const lowest = Math.min(...tiers);
  if (Number.isNaN(declared)) {
    problems.push(`Declare the tier in the Verification section: "Tier: T${computed.tier}".`);
  } else if (lowest < computed.tier) {
    const raised = computed.reasons.filter((reason) => reason.tier > lowest);
    problems.push(
      `Declared T${lowest}, but the diff is T${computed.tier}:`,
      ...raised.map(({ file, tier, why }) => `  T${tier} ${file} (${why})`),
    );
  }

  const tier = Number.isNaN(declared) ? computed.tier : Math.max(declared, computed.tier);
  if (tier === 0) return problems;
  const rows = proofRows(verification).filter((row) => row.filled);
  if (rows.length === 0) {
    problems.push("From T1 up, the Verification table lists each claim with its proof.");
  }
  for (const row of rows) {
    // Code spans and quotes are found as typed, so an entity backtick or quote opens neither, and an entity
    // inside a code span shows as typed.
    const [claim, proof] = [entitiesShown(row.claim), entitiesShown(row.proof)];
    const raw = row.proof;
    // A tag shows nothing; read token by token, a tag whole, so nothing backtracks.
    const proofTokens = [...wordsShown(withoutCodeSpans(raw)).matchAll(/<\/?[a-z][a-z\d-]*(?:\s[^<>]*)?\/?>|[\p{L}\p{N}]/giu)];
    const proofShows = proofTokens.some(([token]) => !token.startsWith("<")) || WORD.test(codeSpanText(raw));
    // A cell that is one quote or code span and nothing else is read as what it says. An underscore
    // around a word is a word character to \b, so `_TBD_` hid it (review of #1130); one inside a name
    // such as `does_not_run_twice` stays.
    const oneSpan = raw.startsWith("`") && codeSpanEnd(raw, 0) === raw.length;
    const shownAs = (tagAs) =>
      shownText(oneSpan || /^("[^"]*"|\u201c[^\u201d]*\u201d)$/.test(raw) ? raw : unquoted(raw), tagAs).replace(
        /(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu,
        " ",
      );
    const said = shownAs(" ");
    const saidJoined = shownAs("");
    // A placeholder or an unproven word is named before a proof that shows nothing, which is what a `<proof>`
    // placeholder also is.
    const hasPlaceholder =
      PLACEHOLDER.test(entitiesShown(withoutCodeSpans(row.claim))) || PLACEHOLDER.test(entitiesShown(withoutCodeSpans(raw)));
    const proofWords = WORD.test(wordsShown(withoutCodeSpans(raw))) || WORD.test(codeSpanText(raw));
    if (!WORD.test(wordsShown(row.claim)) || !proofWords || /^<[^>]*>$/.test(claim)) {
      problems.push(`A row needs both a claim and a proof: "${row.claim || row.proof}".`);
    } else if (hasPlaceholder) {
      problems.push(`Fill in the template's placeholder: "${row.claim}".`);
    } else if (NOT_PROVEN.test(said) || NOT_PROVEN.test(saidJoined) || NOTHING.test(proof) || NOTHING.test(shownText(raw).trim())) {
      problems.push(`Not proven yet: "${row.claim}". Prove it, or descope it as the rules say.`);
    } else if (!proofShows) {
      problems.push(`A row needs both a claim and a proof: "${row.claim}".`);
    }
  }
  for (const label of BELOW_TABLE) {
    // Every line with the label counts, so a later one cannot say TBD behind a filled first one.
    const lines = [...verification.matchAll(new RegExp(`^${LABEL_PREFIX}${label}[*_]{0,2}:(.*)$`, "gim"))];
    if (lines.length === 0 || lines.some(([, after]) => !labelFilled(after))) {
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

// Both real paths, since Node runs a symlink by its target unless told to keep it; a name that is no file (`-`) is never this one.
const entry = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : undefined;
if (entry === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2));
}
