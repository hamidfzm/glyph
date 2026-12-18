import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// A second copy numbers its props, tags or facets apart, with no install warning (GLYPH-H).
const SINGLETONS = [
  "@codemirror/autocomplete",
  "@codemirror/commands",
  "@codemirror/language",
  "@codemirror/search",
  "@codemirror/state",
  "@codemirror/view",
  "@lezer/common",
  "@lezer/highlight",
];

// Each snapshot key is one installed copy: its version or source, plus its peers when they differ.
const SNAPSHOT_KEY = /^ {2}('?)(@?[^@'\s]+)@(.+)\1:(?: \{\})?$/gm;

function installedCopies(lockfile) {
  const text = lockfile.replaceAll("\r\n", "\n");
  const snapshots = text.slice(text.indexOf("\nsnapshots:\n"));
  const copies = new Map();
  for (const [, , name, key] of snapshots.matchAll(SNAPSHOT_KEY)) {
    if (!copies.has(name)) copies.set(name, []);
    copies.get(name).push(key);
  }
  return copies;
}

const lockfile = readFileSync(path.join(import.meta.dirname, "..", "pnpm-lock.yaml"), "utf8");

describe("pnpm-lock.yaml", () => {
  it.each(SINGLETONS)("installs %s as a single copy", (name) => {
    const copies = installedCopies(lockfile).get(name) ?? [];
    const hint =
      copies.length === 0
        ? `${name} is not in the lockfile; drop it from SINGLETONS if it left the tree`
        : `${name} installs as ${copies.join(", ")}; run pnpm update ${name}`;
    expect(copies, hint).toHaveLength(1);
  });

  it("counts each installed copy, from any source and in a CRLF checkout", () => {
    const split = [
      "packages:",
      "",
      "  '@lezer/common@1.5.3':",
      "    resolution: {integrity: sha512-a}",
      "",
      "snapshots:",
      "",
      "  '@lezer/common@1.5.3': {}",
      "",
      "  '@lezer/common@1.5.7': {}",
      "",
      "  '@codemirror/view@6.44.2(@lezer/common@1.5.7)': {}",
      "",
      "  '@codemirror/view@6.44.2(@lezer/common@1.5.3)': {}",
      "",
      "  '@lezer/highlight@https://codeload.github.com/lezer-parser/highlight/tar.gz/0a1b2c':",
      "    dependencies:",
      "      '@lezer/common': 1.5.7",
      "",
      "  '@lezer/highlight@1.2.5':",
      "    dependencies:",
      "      '@lezer/common': 1.5.7",
      "",
      "  style-mod@file:vendor/style-mod: {}",
      "",
      "  style-mod@4.1.5: {}",
      "",
    ].join("\r\n");
    const copies = installedCopies(split);
    expect(copies.get("@lezer/common")).toEqual(["1.5.3", "1.5.7"]);
    expect(copies.get("@codemirror/view")).toHaveLength(2);
    expect(copies.get("@lezer/highlight")).toHaveLength(2);
    expect(copies.get("style-mod")).toEqual(["file:vendor/style-mod", "4.1.5"]);
  });
});
