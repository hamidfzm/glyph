#!/usr/bin/env node
// The risk tier a change earns from the paths it touches, so the scrutiny it
// gets is decided by the diff, not by its author (.claude/rules/verification.md).
//
//   T0  docs and tests, except a deleted test and the RUBRICS below (T1)
//   T1  anything a user or contributor reaches
//   T2  a one-way door: an invariant owner (docs/engineering-invariants.md, as
//       the base had it or as the change has it), a Tauri command, or a path
//       below that a revert does not undo
//
// The tier is a floor: an author may declare a higher one, never a lower one.
//
// Usage: node scripts/risk-tier.mjs [--base <ref>] [--json]

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// One-way doors the invariants doc does not name as owners. An entry ending in
// "/" covers everything below it.
export const ONE_WAY_DOORS = [
  ["src-tauri/capabilities/", "Tauri permission grants"],
  ["src-tauri/tauri.conf.json", "CSP, bundle and file associations"],
  ["src-tauri/tauri.macos.conf.json", "merged over tauri.conf.json"],
  ["src-tauri/tauri.windows.conf.json", "merged over tauri.conf.json"],
  ["src-tauri/tauri.offline-msi.conf.json", "merged over tauri.conf.json"],
  [".github/workflows/", "CI and release: a release publishes to every channel at once"],
  [".github/actions/", "CI and release: a release publishes to every channel at once"],
  ["scripts/bump-version.sh", "release versioning"],
  ["scripts/release-changelog.sh", "release notes"],
  [".github/release-install.md", "release notes"],
  ["scripts/risk-tier.mjs", "CI's proof check: decides every later tier"],
  ["scripts/check-pr-body.mjs", "CI's proof check: decides every later tier"],
  ["src-tauri/src/sync/", "sync writes to the user's own remote"],
  ["src/lib/plugins/apiVersion.ts", "plugin API, shipped ecosystem-wide"],
  ["src/lib/plugins/pluginContext.ts", "plugin API, shipped ecosystem-wide"],
  ["src/lib/plugins/types.ts", "plugin API, shipped ecosystem-wide"],
  ["src/lib/plugins/marketplace.ts", "plugin registry entries, shipped ecosystem-wide"],
  ["src/lib/plugins/sandbox/", "plugin sandbox"],
  ["src/components/markdown/sanitizeSchema.ts", "Markdown sanitizer (INV-5)"],
  ["src/lib/telemetry.ts", "telemetry: a leaked path cannot be recalled"],
  ["src-tauri/src/telemetry.rs", "telemetry: a leaked path cannot be recalled"],
];

// What every later change must prove is decided here: weakening one lowers every later tier.
export const RUBRICS = [
  "docs/engineering-invariants.md",
  "docs/corrections.md",
  "scripts/corrections.test.mjs",
  ".claude/rules/verification.md",
  ".claude/commands/verify.md",
  ".claude/commands/ship.md",
  ".claude/agents/",
];

// Source tests only: a workflow or capability named like a test is still a door.
const TEST = /(\.test\.[cm]?[jt]sx?|\.spec\.ts|(^|\/)tests\.rs|(^|\/)test_support\.rs)$|^src\/test\//;
const COMMAND = /#\[tauri::command/;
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

/**
 * `changes` is `[{ status, file }]` with git's one-letter status; `scope` is the
 * mutation-scoped files, which come back as `mutants` when changed.
 */
export function classify(changes, doors, scope = []) {
  const reasons = changes.map(({ status, file }) => {
    if (RUBRICS.some((entry) => covers(entry, file))) {
      return { file, tier: 1, why: "decides what other changes must prove" };
    }
    if (TEST.test(file)) {
      return status === "D"
        ? { file, tier: 1, why: "deletes a test" }
        : { file, tier: 0, why: "test" };
    }
    const door = doors.find(([entry]) => covers(entry, file));
    if (door) return { file, tier: 2, why: door[1] };
    if (DOC.test(file)) return { file, tier: 0, why: "docs" };
    return { file, tier: 1, why: "reachable by users or contributors" };
  });
  const mutants = changes.map(({ file }) => file).filter((file) => scope.includes(file));
  return { tier: Math.max(0, ...reasons.map((reason) => reason.tier)), reasons, mutants };
}

/** The changed Rust files that define a Tauri command, read through `contents`, as doors. */
export function commandDoors(changes, contents) {
  return changes
    .filter(({ file }) => file.endsWith(".rs") && COMMAND.test(contents(file)))
    .map(({ file }) => [file, "a Tauri command (INV-5)"]);
}

/** `git diff --name-status -z` output as `[{ status, file }]`. */
export function parseNameStatus(output) {
  const fields = output.split("\0").filter(Boolean);
  const changes = [];
  for (let at = 0; at + 1 < fields.length; at += 2) {
    changes.push({ status: fields[at][0], file: fields[at + 1] });
  }
  return changes;
}

const git = (...args) =>
  execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** Every path changed since `fork`, committed or not, untracked files included. */
function changedFiles(fork) {
  const tracked = parseNameStatus(git("diff", "--name-status", "--no-renames", "-z", fork));
  const untracked = git("ls-files", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean);
  return [...tracked, ...untracked.map((file) => ({ status: "A", file }))];
}

/**
 * The tier of the working tree against `base`, with the mutation-scoped files it
 * touches. The owners and the mutation scope are read both as the fork had them
 * and as the change has them, so a change cannot lower its own tier by editing them.
 */
export function riskTier(base = "origin/main") {
  const fork = git("merge-base", base, "HEAD").trim();
  const now = (file) => (existsSync(path.join(ROOT, file)) ? readFileSync(path.join(ROOT, file), "utf8") : "");
  const atFork = (file) => {
    try {
      return git("show", `${fork}:${file}`);
    } catch {
      return "";
    }
  };
  const both = (file) => `${atFork(file)}\n${now(file)}`;
  const changes = changedFiles(fork);
  const doors = [
    ...invariantOwners(atFork("docs/engineering-invariants.md")),
    ...invariantOwners(now("docs/engineering-invariants.md")),
    ...commandDoors(changes, both),
    ...ONE_WAY_DOORS,
  ];
  const scope = [
    ...mutationScope(atFork("src-tauri/.cargo/mutants.toml")),
    ...mutationScope(now("src-tauri/.cargo/mutants.toml")),
  ];
  return classify(changes, doors, scope);
}

/** The ref after `--base`, if the option is given. */
export function baseOption(args) {
  const at = args.indexOf("--base");
  if (at === -1) return undefined;
  const ref = args[at + 1];
  if (!ref || ref.startsWith("--")) throw new Error("--base needs a ref.");
  return ref;
}

function main(args) {
  const result = riskTier(baseOption(args));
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
