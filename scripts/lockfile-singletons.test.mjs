import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// A second copy numbers its props, tags or facets apart, with no install warning (GLYPH-H).
const SINGLETONS = [
  "@codemirror/language",
  "@codemirror/state",
  "@codemirror/view",
  "@lezer/common",
  "@lezer/highlight",
];

const lockfile = readFileSync(path.join(import.meta.dirname, "..", "pnpm-lock.yaml"), "utf8");
// The overrides section above it keys version ranges, not resolved versions.
const packages = lockfile.slice(lockfile.indexOf("\npackages:\n"));

const resolved = new Map();
for (const [, name, version] of packages.matchAll(/^ {2}'?(@?[^@'\s]+)@(\d[^(':]*)/gm)) {
  if (!resolved.has(name)) resolved.set(name, new Set());
  resolved.get(name).add(version);
}

describe("pnpm-lock.yaml", () => {
  it.each(SINGLETONS)("resolves %s to a single version", (name) => {
    const versions = [...(resolved.get(name) ?? [])];
    const hint = `${name} resolves to ${versions.join(", ")}; run pnpm update ${name}`;
    expect(versions, hint).toHaveLength(1);
  });
});
