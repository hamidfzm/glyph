// Corrections made permanent (.claude/rules/verification.md, rule 5). Each test
// is a mistake a reviewer caught once and CI now catches instead. A correction
// with a better home (a type, a Biome rule, a test beside the source) goes
// there; this file holds the repo-wide ones. docs/corrections.md is the ledger.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.join(import.meta.dirname, "..");
const read = (file) => readFileSync(path.join(ROOT, file), "utf8").replaceAll("\r\n", "\n");
const exists = (file) => existsSync(path.join(ROOT, file));
const ignored = (file) => {
  try {
    execFileSync("git", ["check-ignore", "-q", file], { cwd: ROOT });
    return true;
  } catch {
    return false;
  }
};
const listed = (...paths) =>
  execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...paths], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split("\0")
    .filter((file) => file && exists(file));

const agentFiles = listed("CLAUDE.md", "CONTRIBUTING.md", ".github/PULL_REQUEST_TEMPLATE.md", ".claude").filter(
  (file) => file.endsWith(".md"),
);

/** A front matter description, folded (`>`, `|`) or not, as one line. */
function description(text) {
  const front = text.replaceAll("\r\n", "\n").match(/^\uFEFF?---\n([\s\S]*?)\n---/)?.[1] ?? "";
  const lines = front.split("\n");
  const at = lines.findIndex((line) => /^description:/.test(line));
  if (at === -1) return "";
  const first = lines[at].replace(/^description:\s*/, "");
  const rest = [];
  for (const line of lines.slice(at + 1)) {
    if (!/^\s/.test(line)) break;
    rest.push(line.trim());
  }
  return [/^[>|][-+]?$/.test(first) ? "" : first, ...rest].filter(Boolean).join(" ");
}

// Vitest's, Playwright's and node:test's.
const SNAPSHOT =
  /\.(toMatch(Inline|File|Aria)?Snapshot|toThrowErrorMatching(Inline)?Snapshot|toHaveScreenshot)\s*\(|\bassert\.(snapshot|fileSnapshot)\s*\(/;

/** The repo paths a line of `file` names, in backticks or as a relative link, that do not exist. */
function missingPaths(file, line) {
  if (line.includes("glyph-md/")) return [];
  const named = [...line.matchAll(/`((?:src|src-tauri|scripts|docs|samples|\.github|\.claude|\.husky)\/[\w./-]+)`/g)];
  const linked = [
    ...line.matchAll(/\]\(((?!https?:|mailto:|#)[^)#\s<]+)/g),
    ...line.matchAll(/^ {0,3}\[[^\]]+\]:\s*<?((?!https?:|mailto:|#)[^>#\s]+)/g),
  ];
  return [
    ...named.map(([, target]) => target),
    // POSIX, so the repo path reads the same on Windows.
    ...linked.map(([, target]) => path.posix.normalize(path.posix.join(path.posix.dirname(file), target))),
  ].filter((target) => !exists(target) && !ignored(target));
}

/** A YAML line without its comment. */
const uncommented = (line) => line.replace(/(^|\s)#.*$/, "");

const INHERIT = /secrets:\s*["']?inherit\b/;

// `.skip(`, `.skip.each(`, `.concurrent.skip(` and an options object holding `skip`, `todo` or `fails: true` all skip.
const SKIPPED = /\.(skip|todo|fails)\b|\.skipIf\(true\)|\.runIf\(false\)|\{[^}]*["']?\b(skip|todo|fails)["']?\s*:\s*(true\b|!0)/;

/**
 * `text` with each block comment blanked, its line breaks kept. A `/*` in a
 * string, such as the glob `"src/*"`, or one that never closes opens none, and a line comment is left
 * for the line checks; a string other than a template ends with its line.
 */
function withoutBlockComments(text) {
  let kept = "";
  let quote = "";
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    const pair = text.slice(at, at + 2);
    if (quote) {
      kept += char;
      if (char === "\\") kept += text[++at] ?? "";
      else if (char === quote || (char === "\n" && quote !== "`")) quote = "";
    } else if (pair === "//") {
      const close = text.indexOf("\n", at);
      const end = close === -1 ? text.length : close;
      kept += text.slice(at, end);
      at = end - 1;
    } else if (pair === "/*" && text.includes("*/", at + 2)) {
      // One that never closes is no comment, such as a shell glob `feat/*`.
      const end = text.indexOf("*/", at + 2) + 2;
      kept += text.slice(at, end).replace(/[^\n]/g, " ");
      at = end - 1;
    } else {
      if (char === '"' || char === "'" || char === "`") quote = char;
      kept += char;
    }
  }
  return kept;
}

/** The call that names a test or block on line `at`, up to where its body starts, where its options end. */
function callHead(lines, at) {
  const text = lines.slice(at, at + 6).join("\n");
  const body = text.search(/=>|\bfunction\b/);
  return body === -1 ? text : text.slice(0, body);
}

/**
 * Whether `text` holds `anchor` on a line that runs: not a comment, nor a test
 * skipped on its line or the one before or after, nor in a file with a skipped block.
 */
function anchored(text, anchor) {
  if (/^\s*(describe|suite)\b(\.\w+)*(\.(skip|todo)\b|\.skipIf\(true\)|\.runIf\(false\))/m.test(text)) return false;
  // Comments are blanked to find the anchor, but a skip is read as typed, so nothing that looks like a
  // comment (a regex literal holding `/*`) can blank the skip that opens a call.
  const lines = withoutBlockComments(text).split("\n");
  const raw = text.split("\n");
  // A block skipped by its options, read up to its body so a skipped test inside it does not count.
  if (raw.some((line, at) => /^\s*(describe|suite)\b/.test(line) && SKIPPED.test(callHead(raw, at)))) return false;
  return lines.some(
    (line, at) =>
      line.includes(anchor) &&
      !/^\s*(\/\/|#|\*|\/\*)/.test(line) &&
      // Nor in a comment that ends the line (review of #1130), with or without a space before it.
      !/(?<!:)\/\/|(^|\s)#\s|\/\*/.test(line.slice(0, line.indexOf(anchor))) &&
      !SKIPPED.test(raw[at]) &&
      // The line before opens this call, as in `it.skip(` then the name, unless it ends a statement of its own.
      !(SKIPPED.test(raw[at - 1] ?? "") && !/[;}]\s*$/.test(raw[at - 1])) &&
      !SKIPPED.test(callHead(raw, at)),
  );
}

/** The lines of each `actions/checkout` step that leaves the token in .git/config. */
function leakyCheckouts(yaml) {
  const lines = yaml.replaceAll("\r\n", "\n").split("\n");
  const leaky = [];
  lines.forEach((line, at) => {
    // GitHub reads an action's owner and name in any case.
    if (!/(^|[\s{,])uses:\s*["']?actions\/checkout@/i.test(line)) return;
    let start = at;
    while (start > 0 && !/^\s*- /.test(lines[start])) start--;
    const indent = lines[start].indexOf("-");
    let end = at + 1;
    while (end < lines.length && !(lines[end].trim() && lines[end].search(/\S/) <= indent)) end++;
    const step = lines.slice(start, end).map(uncommented);
    if (!step.some((code) => /(^|[\s{,])persist-credentials:\s*["']?false\b/.test(code))) leaky.push(at + 1);
  });
  return leaky;
}

describe("agent instructions", () => {
  it("carry no em dashes", () => {
    expect(agentFiles.filter((file) => read(file).includes("—"))).toEqual([]);
  });

  // The listing of every skill, command and agent is in the prompt on every turn.
  it("keep each description short enough to pay for on every turn", () => {
    const long = agentFiles
      .map((file) => [file, description(read(file))])
      .filter(([, description]) => description.length > 250)
      .map(([file, description]) => `${file} (${description.length} chars)`);
    expect(long).toEqual([]);
  });

  // A line naming another repository (glyph-md/...) names that repository's paths.
  it("name only paths that exist", () => {
    const missing = agentFiles.flatMap((file) =>
      read(file)
        .split("\n")
        .flatMap((line) => missingPaths(file, line).map((target) => `${file}: ${target}`)),
    );
    expect(missing).toEqual([]);
  });
});

describe("tests", () => {
  it("sit beside their source, never in __tests__", () => {
    expect(listed(".").filter((file) => file.split("/").includes("__tests__"))).toEqual([]);
  });

  it("assert behavior, never a snapshot", () => {
    // This file names the matchers to test the detector.
    const snapshots = listed("src", "scripts").filter(
      (file) =>
        /\.(test|spec)\.[cm]?[jt]sx?$/.test(file) &&
        file !== "scripts/corrections.test.mjs" &&
        SNAPSHOT.test(read(file)),
    );
    expect(snapshots).toEqual([]);
  });
});

describe("workflows", () => {
  const yaml = listed(".github/workflows", ".github/actions").filter((file) => /\.ya?ml$/.test(file));
  const code = (file) => read(file).split("\n").map(uncommented);

  it("pin the runner image, never ubuntu-latest", () => {
    expect(yaml.filter((file) => code(file).some((line) => line.includes("ubuntu-latest")))).toEqual([]);
  });

  it("hand a reusable workflow the secrets it names, never all of them", () => {
    expect(yaml.filter((file) => code(file).some((line) => INHERIT.test(line)))).toEqual([]);
  });

  // A token left in .git/config belongs to every install and build script that runs after.
  it("check out without persisting the token", () => {
    expect(yaml.flatMap((file) => leakyCheckouts(read(file)).map((line) => `${file}:${line}`))).toEqual([]);
  });

  // The PR's own copies let a PR drop a door and pass itself at T1 (review of #1130).
  it("judge a PR's proof with the base branch's scripts", () => {
    // From its key to the next job's, without its comments or the lines they leave blank.
    const lines = (read(".github/workflows/ci-smoke.yml").split(/^ {2}proof:$/m)[1] ?? "")
      .split(/^ {2}[\w-]+:$/m)[0]
      .split("\n")
      .map(uncommented)
      .filter((line) => line.trim() !== "");
    const job = lines.join("\n");
    // The workflow's own env and run defaults reach every job, this one included (review of #1130).
    expect(read(".github/workflows/ci-smoke.yml")).not.toMatch(/^(env|defaults):/m);
    // The whole job, word for word but the checkout's pinned commit: a line that only had to appear let
    // a later copy, an `if: false`, another shell or the head branch as BASE_REF judge a PR by its own
    // scripts (review of #1130).
    expect(lines.map((line) => line.trim().replace(/@[0-9a-f]{40}$/, "@<sha>"))).toEqual([
      "name: Proof",
      "if: github.event_name == 'pull_request' && github.event.pull_request.user.login != 'dependabot[bot]'",
      "runs-on: ubuntu-24.04",
      "permissions:",
      "contents: read",
      "steps:",
      "- uses: actions/checkout@<sha>",
      "with:",
      "persist-credentials: false",
      "fetch-depth: 0",
      "filter: blob:none",
      "- name: Check the description proves the change",
      "env:",
      "GH_TOKEN: ${{ github.token }}",
      "NUMBER: ${{ github.event.pull_request.number }}",
      "BASE_REF: ${{ github.event.pull_request.base.ref }}",
      "run: |",
      `gh api "repos/$GITHUB_REPOSITORY/pulls/$NUMBER" --jq '.body // ""' > "$RUNNER_TEMP/pr.md"`,
      'mkdir "$RUNNER_TEMP/proof"',
      "for script in check-pr-body.mjs risk-tier.mjs; do",
      'if [ -n "$(git ls-tree --name-only "origin/$BASE_REF" -- "scripts/$script")" ]; then',
      'git show "origin/$BASE_REF:scripts/$script" > "$RUNNER_TEMP/proof/$script"',
      "else",
      'cp "scripts/$script" "$RUNNER_TEMP/proof/$script"',
      "fi",
      "done",
      'node "$RUNNER_TEMP/proof/check-pr-body.mjs" "$RUNNER_TEMP/pr.md" --base "origin/$BASE_REF"',
    ]);
    // It runs untrusted text through a script, so it holds nothing worth taking and installs nothing.
    expect(job).toMatch(/^ {4}permissions:\n {6}contents: read\n(?! {6})/m);
    // Its one action is the pinned checkout, and it names no secret and runs no package tool.
    expect([...job.matchAll(/uses:\s*["']?([^@\s"']+)/g)].map(([, action]) => action)).toEqual(["actions/checkout"]);
    expect(job).not.toMatch(
      /secrets|\b(pnpm|npm|npx|yarn|corepack|pip3?|pipx|python3?|apt|apt-get|brew|cargo|curl|wget)\b|continue-on-error/,
    );
    // The job copies only these two files, so they may load nothing else.
    for (const script of ["check-pr-body.mjs", "risk-tier.mjs"]) {
      const text = read(`scripts/${script}`);
      const loads = [
        // Every specifier anywhere: a second import on a line, or an apostrophe in a comment between the
        // braces, hid one from a match that started at the line's `import` (review of #1130).
        ...text.matchAll(/\bfrom\s*["']([^"']+)["']/g),
        ...text.matchAll(/\bimport\s*["']([^"']+)["']/g),
      ].map(([, from]) => from);
      expect(loads.filter((from) => !from.startsWith("node:") && !/^\.\/(check-pr-body|risk-tier)\.mjs$/.test(from))).toEqual([]);
      expect(text).not.toMatch(/\bimport\s*\(|\brequire\s*\(|createRequire/);
    }
  });

  // The run-glyph skill, CONTRIBUTING.md and CI each name the tauri-driver version (review of #1130).
  it("pin one tauri-driver version everywhere it is installed", () => {
    const files = [".claude/skills/run-glyph/SKILL.md", "CONTRIBUTING.md", ".github/actions/app-smoke/action.yml"];
    const versions = files.map((file) => [...read(file).matchAll(/tauri-driver(?:-| --version )(\d+\.\d+\.\d+)/g)].map(([, v]) => v));
    expect(versions.every((found) => found.length > 0)).toBe(true);
    expect(new Set(versions.flat()).size).toBe(1);
  });

  // A prose list of channels drifts when a publish job is added.
  it("publish only to channels CONTRIBUTING.md names", () => {
    const jobs = [...read(".github/workflows/release.yml").matchAll(/^ {2}publish-([a-z0-9-]+):/gm)];
    const prose = read("CONTRIBUTING.md")
      .split("\n")
      .find((line) => line.startsWith("The release workflow builds all platforms and publishes to"));
    expect(jobs.length).toBeGreaterThan(0);
    const named = (job) => new RegExp(`\\b${job.replaceAll("-", "[\\s-]")}\\b`, "i").test(prose ?? "");
    expect(jobs.map(([, job]) => job).filter((job) => !named(job))).toEqual([]);
  });
});

// The detectors above, on the inputs that slipped past them once (review of #1130).
describe("the detectors", () => {
  it("read a folded or CRLF description whole", () => {
    expect(description("---\nname: x\ndescription: >\n  first line\n  second line\n---\n")).toBe("first line second line");
    expect(description("---\r\ndescription: one line\r\n---\r\n")).toBe("one line");
    expect(description("no front matter")).toBe("");
    expect(description("\uFEFF---\ndescription: after a byte order mark\n---\n")).toBe("after a byte order mark");
  });

  it("catch every snapshot matcher", () => {
    for (const call of [
      "expect(x).toMatchSnapshot()",
      "expect(x).toMatchInlineSnapshot()",
      "expect(x).toMatchFileSnapshot()",
      "expect(x).toThrowErrorMatchingInlineSnapshot()",
      "await expect(page).toHaveScreenshot()",
      "await expect(locator).toMatchAriaSnapshot()",
      "expect(x).toMatchSnapshot ()",
      "t.assert.snapshot(value)",
      "t.assert.fileSnapshot(value, 'out.snap')",
    ]) {
      expect(SNAPSHOT.test(call)).toBe(true);
    }
    expect(SNAPSHOT.test("expect(x).toEqual(vaultSnapshot(y))")).toBe(false);
  });

  it("catch a checkout whose persist-credentials is commented out, quoted or absent", () => {
    const step = (uses, extra) => `steps:\n  - name: Checkout\n    uses: ${uses}\n    with:\n${extra}  - run: ls\n`;
    expect(leakyCheckouts(step("actions/checkout@abc", "      persist-credentials: false\n"))).toEqual([]);
    expect(leakyCheckouts(step("actions/checkout@abc", "      # persist-credentials: false\n"))).toEqual([3]);
    expect(leakyCheckouts(step('"actions/checkout@abc"', "      fetch-depth: 0\n"))).toEqual([3]);
    expect(leakyCheckouts(step("actions/checkout@abc", "      persist-credentials: false\n").replaceAll("\n", "\r\n"))).toEqual([]);
    expect(leakyCheckouts("steps:\n  - { uses: actions/checkout@abc }\n")).toEqual([2]);
    expect(leakyCheckouts("steps:\n  - uses: Actions/Checkout@abc\n")).toEqual([2]);
    expect(leakyCheckouts("steps:\n  - uses: actions/checkout@abc\n    with: { persist-credentials: false }\n")).toEqual([]);
    expect(leakyCheckouts("steps:\n  - uses: actions/checkout@abc\n    with: # persist-credentials: false\n")).toEqual([2]);
  });

  it("catch secrets inherited in quotes, and an anchor that only a comment or skipped test still holds", () => {
    expect(['secrets: "inherit"', "secrets: 'inherit'", "secrets: inherit"].every((line) => INHERIT.test(line))).toBe(true);
    expect(INHERIT.test("secrets: inherited-token")).toBe(false);
    expect(anchored('it("saves a file", () => {});', "saves a file")).toBe(true);
    expect(anchored('it.skip("saves a file", () => {});', "saves a file")).toBe(false);
    // A skip that wraps, a skipped block, or a test expected to fail ran nothing (review of #1130).
    expect(anchored('it.skip(\n  "saves a file",\n  () => {});', "saves a file")).toBe(false);
    expect(anchored('describe.skip("io", () => {\n  it("saves a file", () => {});\n});', "saves a file")).toBe(false);
    expect(anchored('it.skipIf(true)("saves a file", () => {});', "saves a file")).toBe(false);
    expect(anchored('it.fails("saves a file", () => {});', "saves a file")).toBe(false);
    expect(anchored('describe.skipIf(windows)("io", () => {\n  it("saves a file", () => {});\n});', "saves a file")).toBe(true);
    expect(anchored('// it("saves a file")', "saves a file")).toBe(false);
    expect(anchored(' * "saves a file" is gone', "saves a file")).toBe(false);
    expect(anchored('it("saves", () => { // saves a file', "saves a file")).toBe(false);
    expect(anchored('describe.skipIf(true)("io", () => {\n  it("saves a file", () => {});\n});', "saves a file")).toBe(false);
    expect(anchored('it("opens https://a.b and saves a file", () => {});', "saves a file")).toBe(true);
  });

  // Each of these still counted as a running test (review of #1130).
  it("read an anchor inside a multi-line block comment as gone", () => {
    expect(anchored('/*\nit("saves a file", () => {});\n*/', "saves a file")).toBe(false);
    expect(anchored('x(); /* old:\n  it("saves a file")\n*/\nit("loads", () => {});', "saves a file")).toBe(false);
    expect(anchored('it("loads", () => {}); /* gone */\nit("saves a file", () => {});', "saves a file")).toBe(true);
    expect(anchored('const glob = "src/**/*.ts";\nit("saves a file", () => {});\nconst x = "*/";', "saves a file")).toBe(true);
  });

  it("read an anchor after a // with no space before it as gone", () => {
    expect(anchored('x();// saves a file', "saves a file")).toBe(false);
    // A block comment straight after code, and one in a string, which opens none (review of #1132).
    expect(anchored('x=/* old\nit("saves a file")\n*/', "saves a file")).toBe(false);
    expect(anchored('foo/* old\nit("saves a file")\n*/', "saves a file")).toBe(false);
    // A regex literal that looks like a comment's start cannot blank the skip that opens the call (review of #1132).
    expect(anchored('const re = /\\/*/; it.skip( // */\n  "saves a file", () => {});', "saves a file")).toBe(false);
    expect(anchored('const a = [/*\nit("saves a file")\n*/];', "saves a file")).toBe(false);
    expect(anchored('const glob = "src/*";\nit("saves a file", () => {});\nconst end = "*/";', "saves a file")).toBe(true);
    expect(anchored("// don't\nit(\"saves a file\", () => {});", "saves a file")).toBe(true);
    expect(anchored('it("opens http://a.b and saves a file", () => {});', "saves a file")).toBe(true);
  });

  it("read a concurrent, each, or options-object skip as skipped", () => {
    expect(anchored('describe.concurrent.skip("io", () => {\n  it("saves a file", () => {});\n});', "saves a file")).toBe(false);
    expect(anchored('it.skip.each([1])("saves a file", () => {});', "saves a file")).toBe(false);
    expect(anchored('it("saves a file", { skip: true }, () => {});', "saves a file")).toBe(false);
    expect(anchored('describe("io", { skip: true }, () => {\n  it("saves a file", () => {});\n});', "saves a file")).toBe(false);
    expect(anchored('it.each([1])("saves a file", () => {});', "saves a file")).toBe(true);
    // An option after another, or on the line after the name (review of #1132).
    expect(anchored('it("saves a file", { timeout: 5_000, skip: true }, () => {});', "saves a file")).toBe(false);
    // A todo or expected failure set by options runs nothing either (review of #1132).
    expect(anchored('it("saves a file", { todo: true }, () => {});', "saves a file")).toBe(false);
    expect(anchored('it("saves a file", { fails: true }, () => {});', "saves a file")).toBe(false);
    // Spaced before the colon, a quoted key, or `!0` for true (review of #1132).
    for (const options of ["{ skip : true }", '{ "skip": true }', "{ 'todo': true }", "{ skip: !0 }"]) {
      expect([options, anchored(`it("saves a file", ${options}, () => {});`, "saves a file")]).toEqual([options, false]);
    }
    expect(anchored('it(\n  "saves a file",\n  { skip: true },\n  () => {});', "saves a file")).toBe(false);
    // Options across lines, and on a describe after another option (review of #1132).
    expect(anchored('it("saves a file", {\n  timeout: 1,\n  skip: true,\n}, () => {});', "saves a file")).toBe(false);
    expect(anchored('describe("io", { timeout: 5_000, skip: true }, () => {\n  it("saves a file", () => {});\n});', "saves a file")).toBe(false);
    expect(anchored('it("saves a file", () => {\n  expect(x).toBe(1);\n});\nit("other", { skip: true }, () => {});', "saves a file")).toBe(true);
    // A describe whose options a formatter split onto their own line, and one holding a skipped sibling (review of #1132).
    expect(anchored('describe(\n  "io",\n  { skip: true },\n  () => { it("saves a file", () => {}); });', "saves a file")).toBe(false);
    expect(anchored('describe("io", () => {\n  it("other", { skip: true }, () => {});\n  it("saves a file", () => {});\n});', "saves a file")).toBe(true);
    // A test deep inside a skipped block, past the line-before rule (verification of #1132).
    expect(anchored('describe.concurrent.skip("io", () => {\n  it("other", () => {});\n  it("saves a file", () => {});\n});', "saves a file")).toBe(false);
    expect(anchored('describe("io", { skip: true }, () => {\n  it("other", () => {});\n  it("saves a file", () => {});\n});', "saves a file")).toBe(false);
    expect(anchored('describe(\n  "io",\n  { timeout: 1, skip: true },\n  () => {\n    it("other", () => {});\n    it("saves a file", () => {});\n  });', "saves a file")).toBe(false);
    expect(anchored('it("saves a file", { timeout: 5_000 }, () => {});', "saves a file")).toBe(true);
  });

  it("flag a backticked path or relative link that does not exist", () => {
    expect(missingPaths("CLAUDE.md", "See `scripts/no-such-check.mjs` and [x](docs/gone.md).")).toEqual([
      "scripts/no-such-check.mjs",
      "docs/gone.md",
    ]);
    expect(missingPaths("CLAUDE.md", "[gates]: docs/no-such-gates.md")).toEqual(["docs/no-such-gates.md"]);
    expect(missingPaths(".claude/rules/x.md", "[rule](../../CLAUDE.md) and `scripts/risk-tier.mjs`")).toEqual([]);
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
      return !file || !exists(file) || (anchor !== undefined && !anchored(read(file), anchor));
    });
    expect(broken).toEqual([]);
  });
});
