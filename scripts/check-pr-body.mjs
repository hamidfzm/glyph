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
import { riskTier } from "./risk-tier.mjs";

/** The rows of the table under `## Verification`, as arrays of trimmed cells. */
function proofRows(body) {
  const section = body.split(/^## /m).find((part) => part.startsWith("Verification")) ?? "";
  return section
    .split("\n")
    .filter((line) => line.trim().startsWith("|"))
    .slice(1)
    .filter((line) => !/^\|[\s|:-]*$/.test(line.trim()))
    .map((line) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()));
}

/** `body` as GitHub shows it: without its HTML comments, an unclosed one hiding the rest. */
function visibleText(body) {
  let text = "";
  let at = 0;
  while (true) {
    const open = body.indexOf("<!--", at);
    if (open === -1) return text + body.slice(at);
    text += body.slice(at, open);
    const close = body.indexOf("-->", open + 4);
    if (close === -1) return text;
    at = close + 3;
  }
}

/** What is wrong with `body` for a diff of tier `computed`; empty when nothing is. */
export function checkPrBody(body, computed) {
  const text = visibleText(body);
  const problems = [];

  for (const [phrase] of text.matchAll(/\b(closing|closed out|fixing|resolving) #\d+/gi)) {
    problems.push(`"${phrase}" does not close the issue on merge; write "Closes #N".`);
  }

  const declared = Number(text.match(/^Tier:\s*T([0-2])\b/m)?.[1] ?? Number.NaN);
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
  const rows = proofRows(text).filter((cells) => cells.some(Boolean));
  if (rows.length === 0) {
    problems.push("From T1 up, the Verification table lists each claim with its proof.");
  }
  for (const [claim = "", proof = ""] of rows) {
    if (!claim || !proof) problems.push(`A row needs both a claim and a proof: "${claim || proof}".`);
    else if (/\b(unproven|unverified|refuted|todo|tbd)\b/i.test(proof)) {
      problems.push(`Not proven yet: "${claim}". Prove it, or descope it as the rules say.`);
    }
  }
  return problems;
}

function main([file, ...args]) {
  const baseAt = args.indexOf("--base");
  const computed = riskTier(baseAt === -1 ? undefined : args[baseAt + 1]);
  const problems = checkPrBody(readFileSync(file, "utf8"), computed);
  if (problems.length === 0) {
    console.log(`Proof check passed (diff is T${computed.tier}).`);
    return;
  }
  console.error(problems.join("\n"));
  console.error("See .claude/rules/verification.md.");
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
