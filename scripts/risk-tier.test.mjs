import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { classify, invariantOwners, mutationScope, ONE_WAY_DOORS, ROOT, RUBRICS } from "./risk-tier.mjs";

const read = (file) => readFileSync(path.join(ROOT, file), "utf8");
const owners = invariantOwners(read("docs/engineering-invariants.md"));
const doors = [...owners, ...ONE_WAY_DOORS];
const tierOf = (...files) => classify(files.map((file) => ({ status: "M", file })), doors).tier;

describe("risk tier", () => {
  it("is T0 for docs and tests alone, and for an empty diff", () => {
    expect(tierOf()).toBe(0);
    expect(tierOf("README.md", ".claude/commands/ship.md", "src/hooks/useTabs.closing.test.tsx")).toBe(0);
    expect(tierOf("src-tauri/src/sync/settings_repo/tests.rs", "docs/assets/demo.gif")).toBe(0);
  });

  it("is T1 for code users reach, a deleted test, and the rubrics", () => {
    expect(tierOf("src/components/layout/StatusBar.tsx")).toBe(1);
    expect(classify([{ status: "D", file: "src/lib/linkCodec.test.ts" }], doors).tier).toBe(1);
    expect(tierOf("docs/engineering-invariants.md")).toBe(1);
    expect(tierOf(".claude/agents/verifier.md")).toBe(1);
    expect(tierOf(".claude/commands/verify.md")).toBe(1);
    expect(tierOf(".claude/commands/ship.md")).toBe(0);
  });

  it("is T2 for an invariant owner and for a one-way door below a listed folder", () => {
    expect(tierOf("README.md", "src/hooks/useDocumentSave.ts")).toBe(2);
    expect(tierOf("src-tauri/src/commands/file.rs")).toBe(2);
    expect(tierOf(".github/workflows/release.yml")).toBe(2);
    expect(tierOf("src-tauri/capabilities/default.json")).toBe(2);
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
