#!/usr/bin/env node
// The risk tier a change earns from the paths it touches, so the scrutiny it
// gets is decided by the diff, not by its author (.claude/rules/verification.md).
//
//   T0  docs and source tests, except the RUBRICS below, a deleted test, a
//       test of a T2 file, a test the invariants doc or the corrections
//       ledger cites, a test that names the CSP, and a Markdown test
//       fixture (T1)
//   T1  anything a user or contributor reaches
//   T2  a one-way door: an invariant owner (docs/engineering-invariants.md, as
//       the base had it or as the change has it), a Tauri command, or a path
//       below that a revert does not undo
//
// The tier is a floor: an author may declare a higher one, never a lower one.
//
// Usage: node scripts/risk-tier.mjs [--base <ref>] [--json], from the checkout.
// CI runs the base branch's copy of this file from outside the checkout, so
// the root is the working directory's repository, not this file's.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();

// One-way doors the invariants doc does not name as owners. An entry ending in
// "/" covers everything below it, and a "*" stands for any part of one name.
export const ONE_WAY_DOORS = [
  ["src-tauri/capabilities/", "Tauri permission grants"],
  ["src-tauri/tauri*.conf.json", "CSP, bundle and file associations; platform configs merge over the main one"],
  [".github/workflows/", "CI and release: a release publishes to every channel at once"],
  [".github/actions/", "CI and release: a release publishes to every channel at once"],
  ["scripts/bump-version.sh", "release versioning"],
  ["scripts/release-changelog.sh", "release notes"],
  [".github/release-install.md", "release notes"],
  ["scripts/risk-tier.mjs", "CI's proof check: decides every later tier"],
  ["scripts/check-pr-body.mjs", "CI's proof check: decides every later tier"],
  ["src-tauri/src/lib.rs", "registers the commands the renderer can call (INV-5)"],
  ["src-tauri/src/sync/", "sync writes to the user's own remote"],
  ["src/lib/plugins/apiVersion.ts", "plugin API, shipped ecosystem-wide"],
  ["src/lib/plugins/pluginContext.ts", "plugin API, shipped ecosystem-wide"],
  ["src/lib/plugins/types.ts", "plugin API, shipped ecosystem-wide"],
  ["src/lib/plugins/marketplace.ts", "plugin registry entries, shipped ecosystem-wide"],
  ["src/lib/plugins/sandbox/", "plugin sandbox"],
  ["src/components/markdown/sanitizeSchema.ts", "Markdown sanitizer (INV-5)"],
  ["src/lib/export/pdf.ts", "mounts a document's rendered HTML into the page"],
  ["src/lib/canvas/exportDoc.ts", "mounts a document's rendered HTML into the page"],
  ["src/lib/telemetry.ts", "telemetry: a leaked path cannot be recalled"],
  ["src/lib/sentry.ts", "telemetry: the SDK calls telemetry makes"],
  ["src-tauri/src/telemetry.rs", "telemetry: a leaked path cannot be recalled"],
  ["src-tauri/sentry.json", "telemetry: where reports go"],
  ["DONATE.md", "donation addresses: money sent to a wrong one cannot be recalled"],
  ["docs/assets/donate/", "donation addresses: money sent to a wrong one cannot be recalled"],
  [".github/FUNDING.yml", "donation addresses: money sent to a wrong one cannot be recalled"],
];

// What every later change must prove, the rules the agents doing the work
// follow, and the tools they may use (a command's or skill's front matter) are
// decided here: weakening one lowers every later tier.
export const RUBRICS = [
  "CLAUDE.md",
  "docs/engineering-invariants.md",
  "docs/corrections.md",
  "scripts/corrections.test.mjs",
  ".claude/rules/",
  ".claude/commands/",
  ".claude/skills/",
  ".claude/agents/",
];

// Source test files only: a workflow, action script or capability named like a
// test is still a door, and a shared helper or fixture many tests run is code.
const TEST = /^(src|src-tauri|scripts)\/.*(\.test\.[cm]?[jt]sx?|\.spec\.ts|\/tests\.rs)$/;
// `#[command]`, `#[tauri::command]`, its path forms (`#[::tauri::command]`, `# [tauri :: command]`), and one
// a `cfg_attr` applies.
const COMMAND = /#\s*\[\s*(?:cfg_attr\s*\([^\]]*?,\s*)?(?:(?:::\s*)?tauri\s*::\s*)?command\b/;
// A test that names the CSP pins a one-way door (the CSP in the Tauri configs and the web viewer's page), in any
// case, or through the page helper's names (`cspPage`, `shippedCsp`).
const CSP = /[Cc]ontent-?[Ss]ecurity-?[Pp]olicy|CONTENT-SECURITY-POLICY|\b(?:csp|CSP)(?![a-z])|\bcsp(?=[A-Z])|Csp(?![a-z])/;
const DOC = /\.md$|^docs\//;
const FIXTURE = /(^|\/)fixtures\//;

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

/**
 * The tests the invariants doc and the corrections ledger cite as evidence, as
 * patterns: editing one can gut the proof of an invariant or a correction.
 */
export function citedTests(...docs) {
  const cited = docs.flatMap((doc) => [...doc.matchAll(/`((?:src|src-tauri|scripts)\/[^`\s]+)`/g)].map(([, file]) => file));
  return cited
    .filter((file) => TEST.test(file.replaceAll("*", "x")))
    .map((file) => new RegExp(`^${file.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", "[^/]*")}$`));
}

/** The files `cargo mutants` examines, relative to the repo root. */
export function mutationScope(config) {
  const globs = config.match(/examine_globs\s*=\s*\[([^\]]*)\]/)?.[1] ?? "";
  return [...globs.matchAll(/"([^"]+)"/g)].map(([, file]) => `src-tauri/${file}`);
}

function covers(entry, file) {
  if (entry.endsWith("/")) return file.startsWith(entry);
  if (!entry.includes("*")) return file === entry;
  const [before, after] = entry.split("*");
  return file.startsWith(before) && file.endsWith(after) && !file.slice(before.length).includes("/");
}

/**
 * The door a source test is the test of: one under a door folder, a `tests.rs`
 * beside a door file, or `<name>.test.ts` (or `<name>.<case>.test.ts`) of
 * `<name>.ts`. Gutting its assertions weakens that door's proof.
 */
function testedDoor(test, doors) {
  const folder = test.endsWith("/tests.rs") ? test.slice(0, -"tests.rs".length) : undefined;
  const stem = test.replace(/\.(test|spec)\.[cm]?[jt]sx?$/, "");
  return doors.find(([entry]) => {
    if (entry.endsWith("/")) return test.startsWith(entry);
    if (folder) return entry.startsWith(folder) && !entry.slice(folder.length).includes("/");
    const source = entry.replace(/\.[^./]+$/, "");
    return stem === source || stem.startsWith(`${source}.`);
  });
}

/**
 * `changes` is `[{ status, file }]` with git's one-letter status; `scope` is the
 * mutation-scoped files, which come back as `mutants` when changed.
 */
export function classify(changes, doors, scope = [], cited = [], pinsCsp = []) {
  const reasons = changes.map(({ status, file }) => {
    if (RUBRICS.some((entry) => covers(entry, file))) {
      return { file, tier: 1, why: "decides what other changes must prove" };
    }
    // A door naming this very file wins over its name: a tests.rs can define a command.
    const named = doors.find(([entry]) => !entry.endsWith("/") && covers(entry, file));
    if (named) return { file, tier: 2, why: named[1] };
    if (TEST.test(file)) {
      if (status === "D") return { file, tier: 1, why: "deletes a test" };
      if (cited.some((pattern) => pattern.test(file))) {
        return { file, tier: 1, why: "a test the invariants or the corrections ledger cite" };
      }
      if (pinsCsp.includes(file)) return { file, tier: 1, why: "tests the CSP" };
      const tested = testedDoor(file, doors);
      if (tested) return { file, tier: 1, why: `tests a one-way door (${tested[1]})` };
      return { file, tier: 0, why: "test" };
    }
    const door = doors.find(([entry]) => covers(entry, file));
    if (door) return { file, tier: 2, why: door[1] };
    // A Markdown fixture is test input, which a reviewer reads like code.
    if (DOC.test(file) && !FIXTURE.test(file)) return { file, tier: 0, why: "docs" };
    return { file, tier: 1, why: "reachable by users or contributors" };
  });
  const mutants = changes.map(({ file }) => file).filter((file) => scope.includes(file));
  const tier = reasons.reduce((highest, reason) => Math.max(highest, reason.tier), 0);
  return { tier, reasons, mutants };
}

/** The changed Rust files that define a Tauri command, read through `contents`, as doors. */
export function commandDoors(changes, contents) {
  return changes
    .filter(({ file }) => file.endsWith(".rs") && COMMAND.test(contents(file)))
    .map(({ file }) => [file, "a Tauri command (INV-5)"]);
}

/** The changed source tests that name the CSP, read through `contents`. */
export function cspTests(changes, contents) {
  return changes.filter(({ file }) => TEST.test(file) && CSP.test(contents(file))).map(({ file }) => file);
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

const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** Every path changed since `fork`, committed or not, untracked files included. */
function changedFiles(root, fork) {
  const tracked = parseNameStatus(git(root, "diff", "--name-status", "--no-renames", "-z", fork));
  const untracked = git(root, "ls-files", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean);
  return [...tracked, ...untracked.map((file) => ({ status: "A", file }))];
}

/**
 * The tier of `changes`, given each file's text at the fork and now. The owners,
 * cited tests, commands and mutation scope are read both ways, so a change
 * cannot lower its own tier by editing them.
 */
export function tierFrom(changes, atFork, now) {
  const both = (file) => `${atFork(file)}\n${now(file)}`;
  const ownersBefore = invariantOwners(atFork("docs/engineering-invariants.md"));
  const ownersNow = invariantOwners(now("docs/engineering-invariants.md"));
  const doors = [
    ...ownersBefore,
    ...ownersNow,
    ...commandDoors(changes, both),
    ...ONE_WAY_DOORS,
  ];
  const scope = [
    ...mutationScope(atFork("src-tauri/.cargo/mutants.toml")),
    ...mutationScope(now("src-tauri/.cargo/mutants.toml")),
  ];
  const cited = citedTests(both("docs/engineering-invariants.md"), both("docs/corrections.md"));
  const result = classify(changes, doors, scope, cited, cspTests(changes, both));
  // Dropping an owner lowers every later change to that file, as editing this script would.
  const kept = new Set(ownersNow.map(([file]) => file));
  const dropped = ownersBefore
    .filter(([file]) => !kept.has(file))
    .map(([file, why]) => ({ file: "docs/engineering-invariants.md", tier: 2, why: `drops ${file} (${why})` }));
  if (dropped.length === 0) return result;
  return { ...result, tier: 2, reasons: [...result.reasons, ...dropped] };
}

/** The tier of the working tree of `root` against `base`, with the mutation-scoped files it touches. */
export function riskTier(base = "origin/main", root = ROOT) {
  const fork = git(root, "merge-base", base, "HEAD").trim();
  const now = (file) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), "utf8") : "");
  // Absent at the fork reads as empty; any other failure, such as a blob a
  // partial clone cannot fetch, throws rather than drop the fork's owners.
  const atFork = (file) =>
    git(root, "ls-tree", "--name-only", fork, "--", file).trim() ? git(root, "show", `${fork}:${file}`) : "";
  return tierFrom(changedFiles(root, fork), atFork, now);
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

// Both real paths, since Node runs a symlink by its target unless told to keep it; a name that is no file (`-`) is never this one.
const entry = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : undefined;
if (entry === realpathSync(fileURLToPath(import.meta.url))) main(process.argv.slice(2));
