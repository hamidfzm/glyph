#!/usr/bin/env node
// The risk tier a change earns from the paths it touches, so the scrutiny it
// gets is decided by the diff, not by its author (.claude/rules/verification.md).
//
//   T0  docs and tests, except a deleted test and the RUBRICS below (T1)
//   T1  anything a user or contributor reaches
//   T2  a one-way door: an invariant owner (docs/engineering-invariants.md) or
//       a path below that a revert does not undo
//
// The tier is a floor: an author may declare a higher one, never a lower one.
//
// Usage: node scripts/risk-tier.mjs [--base <ref>] [--json]

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// One-way doors the invariants doc does not name as owners. An entry ending in
// "/" covers everything below it.
export const ONE_WAY_DOORS = [
  ["src-tauri/capabilities/", "Tauri permission grants"],
  ["src-tauri/tauri.conf.json", "CSP, bundle and file associations"],
  [".github/workflows/", "CI and release: a release publishes to every channel at once"],
  [".github/actions/", "CI and release: a release publishes to every channel at once"],
  ["scripts/bump-version.sh", "release versioning"],
  ["scripts/release-changelog.sh", "release notes"],
  ["src-tauri/src/sync/", "sync writes to the user's own remote"],
  ["src/lib/plugins/apiVersion.ts", "plugin API, shipped ecosystem-wide"],
  ["src/lib/plugins/pluginContext.ts", "plugin API, shipped ecosystem-wide"],
  ["src/lib/plugins/sandbox/", "plugin sandbox"],
];

// What every later change must prove is decided here: weakening one lowers every later tier.
export const RUBRICS = [
  "docs/engineering-invariants.md",
  ".claude/rules/verification.md",
  ".claude/commands/verify.md",
  ".claude/agents/",
];

const TEST = /(\.test\.[a-z]+|\.spec\.ts|(^|\/)tests\.rs|(^|\/)test_support\.rs)$|^src\/test\//;
const DOC = /\.md$|^docs\//;

/** The source paths each invariant's Owners line names, as `[path, reason]`. */
export function invariantOwners(doc) {
  const owners = [];
  let invariant = null;
  for (const line of doc.split("\n")) {
    invariant = line.match(/^### (INV-\d+)/)?.[1] ?? invariant;
    if (!invariant || !line.startsWith("- Owners:")) continue;
    for (const [, owner] of line.matchAll(/`((?:src|src-tauri)\/[^`*\s]+)`/g)) {
      if (!TEST.test(owner)) owners.push([owner, `${invariant} owner`]);
    }
  }
  return owners;
}

/** The files `cargo mutants` examines, relative to the repo root. */
export function mutationScope(config) {
  const globs = config.match(/examine_globs\s*=\s*\[([^\]]*)\]/)?.[1] ?? "";
  return [...globs.matchAll(/"([^"]+)"/g)].map(([, file]) => `src-tauri/${file}`);
}

const covers = (entry, file) => file === entry || (entry.endsWith("/") && file.startsWith(entry));

/** `changes` is `[{ status, file }]` with git's one-letter status. */
export function classify(changes, doors) {
  const reasons = changes.map(({ status, file }) => {
    if (TEST.test(file)) {
      return status === "D"
        ? { file, tier: 1, why: "deletes a test" }
        : { file, tier: 0, why: "test" };
    }
    if (RUBRICS.some((entry) => covers(entry, file))) {
      return { file, tier: 1, why: "decides what other changes must prove" };
    }
    if (DOC.test(file)) return { file, tier: 0, why: "docs" };
    const door = doors.find(([entry]) => covers(entry, file));
    if (door) return { file, tier: 2, why: door[1] };
    return { file, tier: 1, why: "reachable by users or contributors" };
  });
  return { tier: Math.max(0, ...reasons.map((reason) => reason.tier)), reasons };
}

/** Every path changed since `base` forked, committed or not, untracked files included. */
export function changedFiles(base) {
  const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
  const lines = (output) => output.split("\n").filter(Boolean);
  const fork = git("merge-base", base, "HEAD").trim();
  const tracked = lines(git("diff", "--name-status", "--no-renames", fork)).map((line) => {
    const [status, file] = line.split("\t");
    return { status: status[0], file };
  });
  const untracked = lines(git("ls-files", "--others", "--exclude-standard"));
  return [...tracked, ...untracked.map((file) => ({ status: "A", file }))];
}

/** The tier of the working tree against `base`, with the mutation-scoped files it touches. */
export function riskTier(base = "origin/main") {
  const read = (file) => readFileSync(path.join(ROOT, file), "utf8");
  const doors = [...invariantOwners(read("docs/engineering-invariants.md")), ...ONE_WAY_DOORS];
  const changes = changedFiles(base);
  const scope = mutationScope(read("src-tauri/.cargo/mutants.toml"));
  const mutants = changes.map(({ file }) => file).filter((file) => scope.includes(file));
  return { ...classify(changes, doors), mutants };
}

function main(args) {
  const baseAt = args.indexOf("--base");
  const result = riskTier(baseAt === -1 ? undefined : args[baseAt + 1]);
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  console.log(`T${result.tier}`);
  for (const { file, tier, why } of result.reasons.filter((r) => r.tier === result.tier)) {
    console.log(`  T${tier}  ${file}  (${why})`);
  }
  for (const file of result.mutants) {
    console.log(`  mutation scope: cargo mutants --in-place --file ${file.replace("src-tauri/", "")}`);
  }
  console.log("Requirements per tier: .claude/rules/verification.md");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
