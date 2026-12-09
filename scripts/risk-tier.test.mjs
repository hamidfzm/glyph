import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  baseOption,
  classify,
  commandDoors,
  invariantOwners,
  mutationScope,
  ONE_WAY_DOORS,
  parseNameStatus,
  ROOT,
  RUBRICS,
} from "./risk-tier.mjs";

const read = (file) => readFileSync(path.join(ROOT, file), "utf8");
const owners = invariantOwners(read("docs/engineering-invariants.md"));
const doors = [...owners, ...ONE_WAY_DOORS];
const tierOf = (...files) => classify(files.map((file) => ({ status: "M", file })), doors).tier;

describe("risk tier", () => {
  it("is T0 for docs and tests alone, and for an empty diff", () => {
    expect(tierOf()).toBe(0);
    expect(tierOf("README.md", ".claude/commands/plan.md", "src/hooks/useTabs.closing.test.tsx")).toBe(0);
    expect(tierOf("src-tauri/src/sync/settings_repo/tests.rs", "docs/assets/demo.gif")).toBe(0);
  });

  it("is T1 for code users reach, a deleted test, and the rubrics", () => {
    expect(tierOf("src/components/layout/StatusBar.tsx")).toBe(1);
    expect(classify([{ status: "D", file: "src/lib/linkCodec.test.ts" }], doors).tier).toBe(1);
    expect(tierOf("docs/engineering-invariants.md")).toBe(1);
    expect(tierOf(".claude/agents/verifier.md")).toBe(1);
    expect(tierOf(".claude/commands/verify.md")).toBe(1);
    expect(tierOf(".claude/commands/ship.md")).toBe(1);
    expect(tierOf("docs/corrections.md")).toBe(1);
    expect(tierOf("scripts/corrections.test.mjs")).toBe(1);
  });

  it("is T2 for an invariant owner and for a one-way door below a listed folder", () => {
    expect(tierOf("README.md", "src/hooks/useDocumentSave.ts")).toBe(2);
    expect(tierOf("src-tauri/src/commands/file.rs")).toBe(2);
    expect(tierOf(".github/workflows/release.yml")).toBe(2);
    expect(tierOf("src-tauri/capabilities/default.json")).toBe(2);
    expect(tierOf("scripts/risk-tier.mjs")).toBe(2);
    expect(tierOf("src/components/markdown/sanitizeSchema.ts")).toBe(2);
  });

  // The test pattern matched any ".test." name, so these were T0 (code review of #1130).
  it("keeps a door named like a test a door", () => {
    expect(tierOf(".github/workflows/nightly.test.yml")).toBe(2);
    expect(tierOf("src-tauri/capabilities/default.test.json")).toBe(2);
  });

  it("covers every Tauri config, since the platform ones merge over the main one", () => {
    const configs = readdirSync(path.join(ROOT, "src-tauri")).filter((file) => /^tauri.*\.conf\.json$/.test(file));
    expect(configs.length).toBeGreaterThan(1);
    for (const file of configs) expect(tierOf(`src-tauri/${file}`)).toBe(2);
  });

  it("makes every Rust file that defines a Tauri command a door", () => {
    const changes = [
      { status: "M", file: "src-tauri/src/plain.rs" },
      { status: "M", file: "src-tauri/src/commands/new.rs" },
    ];
    const contents = (file) => (file.endsWith("new.rs") ? "#[tauri::command]\nfn open() {}" : "fn helper() {}");
    const found = commandDoors(changes, contents);
    expect(found).toEqual([["src-tauri/src/commands/new.rs", "a Tauri command (INV-5)"]]);
    expect(classify(changes, [...doors, ...found]).reasons.map(({ tier }) => tier)).toEqual([1, 2]);
  });

  // A command outside src-tauri/src/commands/ (watcher.rs, sync/ops.rs) is as reachable as one inside it.
  it("finds every command in the app, whatever folder it is in", () => {
    const sources = execFileSync("git", ["ls-files", "-z", "src-tauri/src"], { cwd: ROOT, encoding: "utf8" })
      .split("\0")
      .filter((file) => file.endsWith(".rs"))
      .map((file) => ({ status: "M", file }));
    const found = commandDoors(sources, read);
    expect(found.map(([file]) => file)).toEqual(expect.arrayContaining(["src-tauri/src/watcher.rs", "src-tauri/src/commands/file.rs"]));
    const { reasons } = classify(sources.filter(({ file }) => found.some(([door]) => door === file)), [...doors, ...found]);
    expect(reasons.filter(({ tier }) => tier !== 2)).toEqual([]);
  });

  it("reads git's NUL-separated status, whatever the path holds", () => {
    expect(parseNameStatus("M\0src/caf\u00e9 notes.md\0D\0src/lib/a.test.ts\0")).toEqual([
      { status: "M", file: "src/caf\u00e9 notes.md" },
      { status: "D", file: "src/lib/a.test.ts" },
    ]);
    expect(parseNameStatus("")).toEqual([]);
  });

  it("refuses --base without a ref", () => {
    expect(baseOption(["--json"])).toBeUndefined();
    expect(baseOption(["--base", "v0.29.0"])).toBe("v0.29.0");
    expect(() => baseOption(["--base"])).toThrow("--base needs a ref.");
    expect(() => baseOption(["--base", "--json"])).toThrow("--base needs a ref.");
  });

  it("returns the changed files in mutation scope", () => {
    const scope = mutationScope(read("src-tauri/.cargo/mutants.toml"));
    const changes = [
      { status: "M", file: "src-tauri/src/grants.rs" },
      { status: "M", file: "README.md" },
    ];
    expect(classify(changes, doors, scope).mutants).toEqual(["src-tauri/src/grants.rs"]);
  });

  it("names why each file got its tier", () => {
    const { reasons } = classify([{ status: "M", file: "src/hooks/useDocumentSave.ts" }], doors);
    expect(reasons).toEqual([{ file: "src/hooks/useDocumentSave.ts", tier: 2, why: "INV-1 owner" }]);
  });

  it("reads owners from the invariants doc, leaving out the tests it cites", () => {
    expect(owners).toContainEqual(["src/hooks/useDocumentSave.ts", "INV-1 owner"]);
    expect(owners).toContainEqual(["src-tauri/src/grants.rs", "INV-5 owner"]);
    expect(owners.filter(([file]) => /\.test\./.test(file))).toEqual([]);
  });

  // A renamed file would silently drop out of its tier.
  it("lists only paths that exist", () => {
    const scope = mutationScope(read("src-tauri/.cargo/mutants.toml"));
    expect(scope).toContain("src-tauri/src/grants.rs");
    const missing = [...doors.map(([entry]) => entry), ...scope, ...RUBRICS].filter(
      (entry) => !existsSync(path.join(ROOT, entry)),
    );
    expect(missing).toEqual([]);
  });
});
