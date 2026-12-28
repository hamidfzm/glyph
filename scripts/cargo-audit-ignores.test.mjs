import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (file) => readFileSync(path.join(import.meta.dirname, "..", "src-tauri", file), "utf8");

const ADVISORY = "RUSTSEC-2026-0724";

const atLeast = (version, floor) => version.localeCompare(floor, undefined, { numeric: true }) >= 0;
// The fix is in 6.9.0, and on the 5.x line from 5.19.1.
const isFixed = (version) => atLeast(version, version.startsWith("5.") ? "5.19.1" : "6.9.0");

const lockedZbus = () =>
  Array.from(read("Cargo.lock").matchAll(/^name = "zbus"\r?\nversion = "([^"]+)"/gm), ([, version]) => version);

// The audit says nothing about an advisory it is told to ignore, so while the entry stands
// this is what keeps a vulnerable zbus out of the lockfile.
describe("the ignored zbus advisory", () => {
  it("is still ignored: delete this file with the entry", () => {
    expect(read(".cargo/audit.toml")).toMatch(new RegExp(`^\\s*"${ADVISORY}",`, "m"));
  });

  it("is fixed in every zbus the lockfile holds", () => {
    const versions = lockedZbus();
    expect(versions).not.toHaveLength(0);
    expect(versions.filter((version) => !isFixed(version))).toEqual([]);
  });

  it("tells a fixed version from a vulnerable one", () => {
    expect(["5.19.1", "5.20.0", "6.9.0", "7.0.0"].filter(isFixed)).toHaveLength(4);
    expect(["4.4.0", "5.9.0", "5.14.0", "5.19.0", "6.0.0", "6.8.9"].filter(isFixed)).toEqual([]);
  });
});
