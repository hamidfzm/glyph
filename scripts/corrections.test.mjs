// Corrections made permanent (.claude/rules/verification.md, rule 5). Each test
// is a mistake a reviewer caught once and CI now catches instead. A correction
// with a better home (a type, a Biome rule, a test beside the source) goes
// there; this file holds the repo-wide ones. docs/corrections.md is the ledger.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.join(import.meta.dirname, "..");
const read = (file) => readFileSync(path.join(ROOT, file), "utf8");
const exists = (file) => existsSync(path.join(ROOT, file));
const walk = (dir, keep) =>
  readdirSync(path.join(ROOT, dir), { recursive: true })
    .map((file) => `${dir}/${file.replaceAll(path.sep, "/")}`)
    .filter(keep);
const ignored = (file) => {
  try {
    execFileSync("git", ["check-ignore", "-q", file], { cwd: ROOT });
    return true;
  } catch {
    return false;
  }
};

const agentFiles = ["CLAUDE.md", ...walk(".claude", (file) => file.endsWith(".md"))].filter(
  (file) => !ignored(file),
);

describe("agent instructions", () => {
  it("carry no em dashes", () => {
    expect(agentFiles.filter((file) => read(file).includes("—"))).toEqual([]);
  });

  // The listing of every skill, command and agent is in the prompt on every turn.
  it("keep each description short enough to pay for on every turn", () => {
    const long = agentFiles
      .map((file) => [file, read(file).match(/^---\n[\s\S]*?^description:\s*(.*)$/m)?.[1] ?? ""])
      .filter(([, description]) => description.length > 250)
      .map(([file, description]) => `${file} (${description.length} chars)`);
    expect(long).toEqual([]);
  });

  // A line naming another repository (glyph-md/...) names that repository's paths.
  it("name only paths that exist", () => {
    const missing = [];
    for (const file of agentFiles) {
      for (const line of read(file).split("\n")) {
        if (line.includes("glyph-md/")) continue;
        const named = [...line.matchAll(/`((?:src|src-tauri|scripts|docs|samples|\.github|\.claude|\.husky)\/[\w./-]+)`/g)];
        const linked = [...line.matchAll(/\]\(((?!https?:|mailto:|#)[^)#\s<]+)/g)];
        const targets = [
          ...named.map(([, target]) => target),
          ...linked.map(([, target]) => path.relative(ROOT, path.join(ROOT, path.dirname(file), target))),
        ];
        for (const target of targets) {
          if (!exists(target) && !ignored(target)) missing.push(`${file}: ${target}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});

describe("tests", () => {
  it("sit beside their source, never in __tests__", () => {
    expect(walk("src", (file) => file.split("/").includes("__tests__"))).toEqual([]);
  });

  it("assert behavior, never a snapshot", () => {
    const snapshots = walk("src", (file) => /\.test\.tsx?$/.test(file)).filter((file) =>
      /\btoMatch(Inline)?Snapshot\(/.test(read(file)),
    );
    expect(snapshots).toEqual([]);
  });
});

describe("workflows", () => {
  const yaml = [
    ...walk(".github/workflows", (file) => file.endsWith(".yml")),
    ...walk(".github/actions", (file) => file.endsWith(".yml")),
  ];
  const code = (file) => read(file).split("\n").filter((line) => !line.trim().startsWith("#"));

  it("pin the runner image, never ubuntu-latest", () => {
    expect(yaml.filter((file) => code(file).some((line) => line.includes("ubuntu-latest")))).toEqual([]);
  });

  it("hand a reusable workflow the secrets it names, never all of them", () => {
    expect(yaml.filter((file) => code(file).some((line) => /secrets:\s*inherit/.test(line)))).toEqual([]);
  });

  // A token left in .git/config belongs to every install and build script that runs after.
  it("check out without persisting the token", () => {
    const leaky = [];
    for (const file of yaml) {
      const lines = read(file).split("\n");
      lines.forEach((line, at) => {
        if (!line.includes("uses: actions/checkout@")) return;
        let start = at;
        while (start > 0 && !/^\s*- /.test(lines[start])) start--;
        const indent = lines[start].indexOf("-");
        let end = at + 1;
        while (end < lines.length && !(lines[end].trim() && lines[end].search(/\S/) <= indent)) end++;
        const step = lines.slice(start, end).join("\n");
        if (!/persist-credentials:\s*false/.test(step)) leaky.push(`${file}:${at + 1}`);
      });
    }
    expect(leaky).toEqual([]);
  });

  // A prose list of channels drifts when a publish job is added.
  it("publish only to channels CONTRIBUTING.md names", () => {
    const jobs = [...read(".github/workflows/release.yml").matchAll(/^ {2}publish-([a-z]+):/gm)];
    const prose = read("CONTRIBUTING.md")
      .split("\n")
      .find((line) => line.startsWith("The release workflow builds all platforms and publishes to"));
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs.map(([, job]) => job).filter((job) => !prose?.toLowerCase().includes(job))).toEqual([]);
  });
});

describe("the gates", () => {
  // CI's Lint job fails on warnings; a local gate that passes them sends red PRs.
  it("fail on Biome warnings, as CI does", () => {
    const { scripts } = JSON.parse(read("package.json"));
    expect([scripts.check, scripts.lint].filter((script) => !script.includes("--error-on-warnings"))).toEqual([]);
  });
});

describe("the corrections ledger", () => {
  it("points every entry at a check that exists", () => {
    const rows = read("docs/corrections.md")
      .split("\n")
      .filter((line) => line.startsWith("|") && !/^\|[\s|:-]*$/.test(line))
      .slice(1);
    expect(rows.length).toBeGreaterThan(0);
    const broken = rows.filter((row) => {
      const check = row.split("|").at(-2) ?? "";
      const [, file, anchor] = check.match(/`([^`]+)`(?:\s+"([^"]+)")?/) ?? [];
      return !file || !exists(file) || (anchor !== undefined && !read(file).includes(anchor));
    });
    expect(broken).toEqual([]);
  });
});
