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

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const NOT_PROVEN = /\b(unproven|unverified|refuted|todo|tbd|not yet)\b|\bn\/a\b/i;

/** One line's text outside HTML comments, and whether a comment is still open at its end. */
function uncommented(line, inComment) {
  let text = "";
  let at = 0;
  while (at < line.length) {
    if (inComment) {
      const close = line.indexOf("-->", at);
      if (close === -1) return { text, inComment };
      inComment = false;
      at = close + 3;
      continue;
    }
    const open = line.indexOf("<!--", at);
    const tick = line.indexOf("`", at);
    const spanEnd = tick === -1 ? -1 : line.indexOf("`", tick + 1);
    // A `<!--` inside a code span is text GitHub shows, not a comment.
    if (spanEnd !== -1 && (open === -1 || tick < open)) {
      text += line.slice(at, spanEnd + 1);
      at = spanEnd + 1;
    } else if (open !== -1) {
      text += line.slice(at, open);
      inComment = true;
      at = open + 4;
    } else {
      text += line.slice(at);
      at = line.length;
    }
  }
  return { text, inComment };
}

/** The prose GitHub renders from `body`: no HTML comments (an unclosed one hides the rest) and no fenced code. */
function visibleText(body) {
  const kept = [];
  let fence = "";
  let inComment = false;
  for (const line of body.split("\n")) {
    if (fence) {
      if (line.trim().startsWith(fence)) fence = "";
      continue;
    }
    const opening = inComment ? undefined : line.match(FENCE)?.[1];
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

/** `text` without its code spans and quoted strings, which name things rather than say them. */
function unquoted(text) {
  const outside = (parts) => parts.filter((_, at) => at % 2 === 0).join(" ");
  return outside(outside(text.split("`")).split('"'));
}

/** The rows of the section's table, as arrays of trimmed cells; an escaped `\|` stays in its cell. */
function proofRows(section) {
  return section
    .split("\n")
    .filter((line) => line.trim().startsWith("|"))
    .slice(1)
    .filter((line) => !/^\|[\s|:-]*$/.test(line.trim()))
    .map((line) =>
      line
        .trim()
        .replace(/^\||\|$/g, "")
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim()),
    );
}

/** What is wrong with `body` for a diff of tier `computed`; empty when nothing is. */
export function checkPrBody(body, computed) {
  const text = visibleText(body);
  const section = text.split(/^## /m).find((part) => part.startsWith("Verification")) ?? "";
  const problems = [];

  for (const [phrase] of unquoted(text).matchAll(/\b(closing|closed out|fixing|resolving) #\d+/gi)) {
    problems.push(`"${phrase}" does not close the issue on merge; write "Closes #N".`);
  }

  const declared = Number(section.match(/^Tier:\s*T([0-2])\b/m)?.[1] ?? Number.NaN);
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
  const rows = proofRows(section).filter((cells) => cells.some(Boolean));
  if (rows.length === 0) {
    problems.push("From T1 up, the Verification table lists each claim with its proof.");
  }
  for (const [claim = "", proof = ""] of rows) {
    if (!/\w/.test(claim) || !/\w/.test(proof)) {
      problems.push(`A row needs both a claim and a proof: "${claim || proof}".`);
    } else if (NOT_PROVEN.test(unquoted(proof))) {
      problems.push(`Not proven yet: "${claim}". Prove it, or descope it as the rules say.`);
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
