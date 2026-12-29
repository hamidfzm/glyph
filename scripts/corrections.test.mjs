// Corrections made permanent (.claude/rules/verification.md, rule 5). Each test
// is a mistake a reviewer caught once and CI now catches instead. A correction
// with a better home (a type, a Biome rule, a test beside the source) goes
// there; this file holds the repo-wide ones.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { load } from "js-yaml";
import ts from "typescript";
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

// A Rust test's own unique temp folder: a `unique_tmp` of its own, or the recipe inline (the temp directory joined
// with a name holding the process id and the time).
const OWN_TEMP_FOLDER = /\bfn unique_tmp\b|temp_dir\(\)\s*\.join\(format!\([^;]*?process::id\(\)[^;]*?as_nanos\(\)/;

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
    ...linked.map(([, target]) => path.posix.join(path.posix.dirname(file), target)),
  ].filter((target) => !exists(target) && !ignored(target));
}

/** A YAML line without its comment. */
const uncommented = (line) => line.replace(/(^|\s)#.*$/, "");

const INHERIT = /secrets:\s*["']?inherit\b/;

// What a slash follows where it opens a regex literal, not a division. A heuristic: it misses one after `=>` or
// `return`, which reads on as code.
const VALUE_START = /^$|[(,=:[!&|?{;+\-*%~^]/;

/**
 * `text` without its comments: a block comment blanked, its line breaks kept, and a line comment dropped. A `/*` in
 * a string, such as the glob `"src/*"`, or one that never closes opens none; a string other than a template ends with
 * its line. A slash after a VALUE_START character opens a regex literal, whose `/*` or `//`, as in `/\/*$/`, opens
 * nothing.
 */
function withoutComments(text) {
  let kept = "";
  let quote = "";
  let inClass = false;
  let last = "";
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    const pair = text.slice(at, at + 2);
    if (quote) {
      kept += char;
      if (char === "\\") kept += text[++at] ?? "";
      else if (char === "\n" && quote !== "`") quote = "";
      else if (quote === "/" && (char === "[" || char === "]")) inClass = char === "[";
      else if (char === quote && !inClass) quote = "";
    } else if (pair === "//") {
      const close = text.indexOf("\n", at);
      at = (close === -1 ? text.length : close) - 1;
      continue;
    } else if (pair === "/*" && text.includes("*/", at + 2)) {
      // One that never closes is no comment, such as a shell glob `feat/*`.
      const end = text.indexOf("*/", at + 2) + 2;
      kept += text.slice(at, end).replace(/[^\n]/g, " ");
      at = end - 1;
      continue;
    } else {
      if (char === '"' || char === "'" || char === "`" || (char === "/" && VALUE_START.test(last))) {
        quote = char;
        inClass = false;
      }
      kept += char;
    }
    // The last character of code a slash follows; the comment branches `continue` past this.
    if (/\S/.test(char)) last = char;
  }
  return kept;
}

// Node runs a script by its real path, so through a symlink (macOS's temp folder sits behind one) a guard
// on another path can miss, and the script exits 0 having done nothing.
const ARGV = /\bprocess\s*\.\s*argv\s*(?:(?:\?\.)?\s*\[\s*["']?1["']?\s*\]|\??\.\s*at\(\s*1\s*\))/;
// The whole of `argv`, not a slice or an element of it.
const ARGV_ALL = /\bprocess\s*\.\s*argv\b(?!\s*(?:\??\.|\[))/;
// `argv` imported from node:process is the process's; any other bare `argv` is the script's own variable.
const ARGV_IMPORT = /\bimport\s*\{[^}]*\bargv\b[^}]*\}\s*from\s*["'](?:node:)?process["']/;
// The script's path as Node was given it, also through a bracket or a destructuring.
const SCRIPT_PATH = new RegExp(
  [
    ARGV.source,
    `\\[\\s*["']argv["']\\s*\\]\\s*\\[\\s*["']?1["']?\\s*\\]`,
    `(?:\\[\\s*(?:[\\w$]+\\s*)?,\\s*[\\w$]+[^\\]]*\\]|\\{[^}]*\\b1\\s*:[^}]*\\})\\s*=\\s*(?:${ARGV_ALL.source})`,
  ].join("|"),
);
// The script's path as an argument, where TypeScript may add `!` or `as string`.
const SCRIPT_ARG = `\\s*(?:${ARGV.source})(?:\\s*!|\\s+as\\s+string)?\\s*`;
const EXISTS = new RegExp(`existsSync\\(${SCRIPT_ARG}\\)`);
// What the guard does with it: tests it is there (though not where it is compared, as in `self === argv[1] &&`),
// finds that it exists, and makes it real.
const GUARDED_READS = new RegExp(
  `realpathSync(?:\\.native)?\\(${SCRIPT_ARG}\\)|${EXISTS.source}|(?<![=!]=\\s*)(?:${ARGV.source})\\s*&&`,
  "g",
);
// The module's path, from `fileURLToPath` on any namespace or `import.meta.filename`; MODULE adds its URL.
const MODULE_PATH = /(?:[\w$]+\s*\.\s*)?fileURLToPath\(\s*import\.meta\.url\s*\)|import\.meta\.filename\b/;
const MODULE = new RegExp(`${MODULE_PATH.source}|import\\.meta\\.url\\b`);
const REAL_MODULE = new RegExp(`realpathSync(?:\\.native)?\\(\\s*(?:${MODULE_PATH.source})\\s*\\)`, "g");
// The module's folder, or a path relative to it, which a guarded script may still take from its plain location.
const MODULE_FOLDER = new RegExp(
  `dirname\\(\\s*(?:${MODULE_PATH.source})\\s*\\)|new URL\\(\\s*(?<q>["'\`])[^"'\`]*\\k<q>\\s*,\\s*import\\.meta\\.url\\s*\\)`,
  "g",
);
// The module's path compared as it is, bare or in parentheses that are not a call's, or looked for in `argv`.
const PLAIN_MODULE = new RegExp(
  [
    `[!=]==?[\\s(]*(?:${MODULE.source})`,
    `(?<![\\w$.]\\s*)\\(\\s*(?:${MODULE.source})\\s*\\)\\s*[!=]==?`,
    `(?:${MODULE.source})\\s*[!=]==?`,
    `\\bargv\\s*\\??\\.\\s*(?:includes|indexOf)\\(\\s*(?:${MODULE.source})`,
  ].join("|"),
);

/**
 * Whether `text` guards its entry point on a plain path. The real-path guard tests the script's path, finds that it
 * exists and makes it real, and compares it with the module's path made real; past that, a guarded script reads the
 * script's path nowhere else and takes only its folder from its own location.
 */
function plainEntryGuard(text) {
  // Read as code: comments of both kinds dropped, and a regex literal's `/*` or `//` read as no comment.
  let code = withoutComments(text.replaceAll("\r\n", "\n")).replace(/\s+/g, " ");
  if (ARGV_IMPORT.test(code)) code = code.replace(/(?<![\w$]|\.\s*)\bargv\b/g, "process.argv");
  if (PLAIN_MODULE.test(code)) return true;
  if (!SCRIPT_PATH.test(code)) return false;
  const rest = code.replace(GUARDED_READS, "").replace(REAL_MODULE, "").replace(MODULE_FOLDER, "");
  return SCRIPT_PATH.test(rest) || MODULE.test(rest) || !EXISTS.test(code) || !code.match(REAL_MODULE);
}

// The argument of an `import()` that names its module in full: a string, or a URL relative to the file.
const FULL_PATH = /^(?:"([^"]+)"|new URL\(\s*"([^"]+)",\s*import\.meta\.url\s*\)\.href)$/;

/** What a TypeScript file imports at run time, as it names it. A path an `import()` computes is undefined. */
function runtimeImports(text) {
  // Its types are erased first, as Node does.
  const { outputText } = ts.transpileModule(text, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, verbatimModuleSyntax: true },
  });
  const source = ts.createSourceFile("module.js", outputText, ts.ScriptTarget.ESNext);
  const names = [];
  const visit = (node) => {
    if (node.moduleSpecifier) names.push(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [, name, relative] = node.arguments[0].getText(source).match(FULL_PATH) ?? [];
      names.push(name ?? relative);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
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

const UPLOADER_ACTIONS = ["actions/checkout", "actions/download-artifact", "codecov/codecov-action"];
// Bundle analysis has no Codecov action: ci-build.yml sends the stats with two HTTP requests. Each command an
// uploader may run, with the options that would read its config or program from a file, such as an artifact.
const UPLOADER_COMMANDS = {
  curl: /\s"?(-[^\s-]*K|--config\b)/,
  jq: /\s"?(-[^\s-]*[fL]|--from-file\b|--library-path\b)/,
};
// GitHub reads a secret's name in any case, and toJSON(secrets) holds them all.
const CODECOV_TOKEN = /\bsecrets\s*(\.\s*CODECOV_TOKEN\b|\[\s*['"]CODECOV_TOKEN['"]\s*\])|\btoJSON\(\s*secrets\s*\)/i;

/**
 * A bash script without what runs nothing: comments, single-quoted strings, escaped characters and line breaks. It
 * guards against a job growing an install or a build, not against a script written to slip past it: it knows the
 * forms the detector test lists.
 */
function codeOf(script) {
  // Left to right, so a quote or # inside another quote is text.
  return script.replace(/\\\n|\\.|"(\\[\s\S]|[^"\\])*"|'[^']*'|(?<!\S)#.*/g, (token) => {
    if (token === "\\\n" || token[0] === "#") return "";
    if (token[0] === "\\") return "_";
    if (token[0] === "'") return "''";
    // A command substitution inside double quotes still runs. Its own quotes and comments read as text here, which
    // can only show more commands.
    return `"${codeOf(token.slice(1, -1).replace(/['#]/g, "_"))}"`;
  });
}

/** The simple commands a bash script runs: each line, pipeline stage, list item and substitution. */
function commandsOf(script) {
  return (
    codeOf(script)
      .split(/\$\(|[<>]\(|`|\|\|?|&&?|;|\n/)
      // Past the assignments in front of a command, and the one a substitution fills.
      .map((part) => part.replace(/^[\s(){}!]*(\w+=\S*(\s+|$))*/, "").trim())
      .filter(Boolean)
  );
}

function uploaderCommand(command) {
  const name = command.split(/[\s)"]/)[0];
  return Object.hasOwn(UPLOADER_COMMANDS, name) && !UPLOADER_COMMANDS[name].test(command);
}

/**
 * The jobs of a workflow that upload to Codecov or hold its token and also run another action, any command beside
 * the Codecov action, or unpack an artifact anywhere but the runner's temp folder (in the checkout, one could write
 * the .git config the uploader's git reads). A token job's run step is bash and runs only curl and jq, neither reading
 * its config or program from a file; it names none of $GITHUB_ENV, $GITHUB_PATH, $GITHUB_OUTPUT and $GITHUB_STATE,
 * and holds no ${{ }} expression.
 */
function unsafeUploaders(yaml) {
  const workflow = load(yaml) ?? {};
  // GitHub reads an action's owner and name in any case.
  const action = (step) => step.uses?.split("@")[0].toLowerCase();
  const codecovAction = (job) => (job.steps ?? []).some((step) => action(step) === "codecov/codecov-action");
  const intoCheckout = (step) => {
    if (action(step) !== "actions/download-artifact") return false;
    const path = String(step.with?.path ?? "");
    return !/^\$\{\{\s*runner\.temp\s*\}\}/.test(path) || path.includes("..");
  };
  const unsafe = (job, step) => {
    if (step.run === undefined) return !UPLOADER_ACTIONS.includes(action(step)) || intoCheckout(step);
    // The Codecov action runs git, which a GIT_CONFIG_* line in $GITHUB_ENV reconfigures.
    if (codecovAction(job)) return true;
    const shell = step.shell ?? job.defaults?.run?.shell ?? workflow.defaults?.run?.shell;
    const run = String(step.run);
    // What a step writes to these files reaches the steps after it, and GitHub writes a ${{ }} value into the script
    // itself: a value goes through env.
    const unsafeText = /\bGITHUB_(ENV|PATH|OUTPUT|STATE)\b|\$\{\{/;
    return shell !== "bash" || unsafeText.test(run) || !commandsOf(run).every(uploaderCommand);
  };
  return Object.entries(workflow.jobs ?? {})
    .filter(([, job]) => {
      const uploads = codecovAction(job) || CODECOV_TOKEN.test(JSON.stringify([workflow.env, job]));
      return uploads && (job.steps ?? []).some((step) => unsafe(job, step));
    })
    .map(([id]) => id);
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

  it("never spy on Storage.prototype", () => {
    // happy-dom binds each Storage method onto the instance at its first read, so the spy is shadowed: two
    // tests that claimed to block or watch storage passed with their subject broken. Assert on storage itself.
    const spies = listed("src", "scripts").filter(
      (file) =>
        /\.(test|spec)\.[cm]?[jt]sx?$/.test(file) &&
        file !== "scripts/corrections.test.mjs" &&
        /spyOn\(\s*Storage\.prototype/.test(read(file)),
    );
    expect(spies).toEqual([]);
  });

  it("make a unique temp folder with the one shared Rust helper", () => {
    // Nine Rust test modules kept a copy each, and review of the change that merged them found a tenth inline.
    const helper = "src-tauri/src/vault/test_support.rs";
    const copies = listed("src-tauri").filter(
      (file) => file.endsWith(".rs") && file !== helper && OWN_TEMP_FOLDER.test(read(file)),
    );
    expect(copies).toEqual([]);
  });

  // Plain Node runs that suite and resolves neither an import without its extension nor the @/ alias. A pull request
  // only warns when the suite fails, so an import missing its extension reached main (#1191).
  it("load every module of the built-app smoke in plain Node", () => {
    const names = runtimeImports(read("src/test/app/smoke.spec.ts"));
    expect(names, "write each path out in full, or this check cannot load the module").not.toContain(undefined);
    const loads = names.map((name) => {
      const module = name.startsWith(".") ? pathToFileURL(path.join(ROOT, "src/test/app", name)).href : name;
      return `await import(${JSON.stringify(module)});`;
    });
    const { status, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", loads.join("\n")], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(status, `give a relative import its .ts extension, and use no @/ alias:\n${stderr}`).toBe(0);
  });
});

describe("scripts", () => {
  // The proof check and the tier script each had a plain guard fixed (review of #1130), and this check found two
  // older scripts still on theirs.
  it("guard their entry point by real paths, never plain ones", () => {
    // This file names the plain forms to test the detector.
    const code = listed(".").filter((file) => /\.[cm]?[jt]sx?$/.test(file) && file !== "scripts/corrections.test.mjs");
    expect(
      code.filter((file) => plainEntryGuard(read(file))),
      "guard the entry point as scripts/risk-tier.mjs does, read process.argv[1] nowhere else, and take nothing but the folder from import.meta.url",
    ).toEqual([]);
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

  // The Codecov action writes its token to $GITHUB_ENV, where every later step reads it, and runs git and pip,
  // which a package installed earlier in the job can shadow on $GITHUB_PATH (review of #1181). An artifact unpacked
  // into the checkout can write its .git (review of #1182). The Vite build read the token for bundle analysis, so every
  // package the build loads could (review of #1182).
  it("upload to Codecov from a job that runs nothing else", () => {
    expect(
      yaml.flatMap((file) => unsafeUploaders(read(file)).map((job) => `${file}: ${job}`)),
      "hand the reports over as an artifact to a job that only checks out, downloads them under ${{ runner.temp }} and runs the Codecov action, or curl and jq in bash",
    ).toEqual([]);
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

/** A Ruby line without its comment: `#{` opens an interpolation, not a comment. */
const rubyCode = (line) => line.replace(/(^|\s)#(?!\{).*$/, "");
// A shell_output call, with or without parentheses, asking for an exit status other than 0.
const EXIT_STATUS = /\bshell_output[\s(]+"[^"]*"\s*,(?!\s*0\b)/;

describe("package recipes", () => {
  // Launchpad builds each declared architecture the PPA enables, and each build installs the directory named for it.
  it("declare for the PPA exactly the architectures whose binaries the source package carries", () => {
    const job = (read(".github/workflows/release.yml").split(/^ {2}publish-ppa:$/m)[1] ?? "")
      .split(/^ {2}[\w-]+:$/m)[0]
      .split("\n")
      .map(uncommented)
      .join("\n");
    const unpacks = [...job.matchAll(/dpkg-deb -x "?Glyph_\$\{VERSION\}_(\w+)\.deb"? (\S+)/g)];
    // The orig tarball is made of /tmp/glyph-${VERSION}.
    expect(
      unpacks.filter(([, arch, dir]) => dir !== `/tmp/glyph-\${VERSION}/${arch}`).map(([line]) => line),
      "each .deb must unpack into the source tree's directory for its architecture",
    ).toEqual([]);
    const unpacked = [...new Set(unpacks.map(([, arch]) => arch))].sort();
    expect(
      unpacked.filter((arch) => !job.includes(`--pattern "Glyph_\${VERSION}_${arch}.deb"`)),
      "publish-ppa must download each .deb it unpacks",
    ).toEqual([]);
    // Every package's field, in any case, continuation lines included and comments between them dropped.
    const declared = [
      ...read("ppa/debian/control")
        .replace(/^#.*\n/gm, "")
        .matchAll(/^Architecture:(.*(?:\n[ \t].*)*)/gim),
    ].map(([, list]) => list.trim().split(/\s+/).sort());
    expect(unpacked, "publish-ppa must spell out each .deb it unpacks").not.toEqual([]);
    expect(declared).not.toEqual([]);
    expect(declared, "every package in ppa/debian/control must declare the architectures publish-ppa unpacks").toEqual(
      declared.map(() => unpacked),
    );
    expect(read("ppa/debian/rules"), "debian/rules must install the build's own architecture's files").toMatch(
      /^\tdh_install --sourcedir=\$\(DEB_HOST_ARCH\)$/m,
    );
  });

  // shell_output's second argument is the exit status it requires, and `glyph --version` exits 0, the default.
  it("expect the Homebrew formula's version check to succeed", () => {
    const checks = read("homebrew/glyph-formula.rb.template")
      .split("\n")
      .map(rubyCode)
      .filter((line) => /\bshell_output\b.*\bglyph (--version|-V)\b/.test(line));
    expect(checks, "the formula's test runs glyph --version").not.toEqual([]);
    expect(
      checks.filter((line) => EXIT_STATUS.test(line)),
      "glyph --version exits 0: drop the exit status argument",
    ).toEqual([]);
  });
});

// The detectors above, on the inputs that slipped past them once (review of #1130).
describe("the detectors", () => {
  it("catch an exit status but 0 on shell_output, with or without parentheses", () => {
    const asks = ['shell_output("#{bin}/glyph --version", 1)', 'shell_output "#{bin}/glyph -V", 1', 'shell_output("x",01)'];
    const fine = ['shell_output("#{bin}/glyph --version")', 'shell_output("#{bin}/glyph --version", 0)', 'shell_output "x",0'];
    expect(asks.filter((call) => !EXIT_STATUS.test(call))).toEqual([]);
    expect(fine.filter((call) => EXIT_STATUS.test(call))).toEqual([]);
  });

  it("keep a Ruby interpolation, dropping only the comment", () => {
    expect(rubyCode('shell_output("env LANG=C #{bin}/glyph --version", 1) # was 0')).toBe(
      'shell_output("env LANG=C #{bin}/glyph --version", 1)',
    );
  });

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

  it("find what a TypeScript file imports at run time, and a path it computes", () => {
    const code = [
      'import { type A, b } from "./b.ts";',
      'import type { C } from "./c";',
      'import "@/side";',
      'const d = (await import("@/d")) as typeof import("./types");',
      "const e = await import(",
      '  new URL("../e.ts", import.meta.url).href',
      ");",
      '// import("./comment")',
      'const f = ["a string that ends in from", "g", "await import(url);"];',
    ];
    expect(runtimeImports(code.join("\n"))).toEqual(["./b.ts", "@/side", "@/d", "../e.ts"]);
    for (const computed of [
      "import(name)",
      'import("./b.ts" + name)',
      "import(`./${name}.ts`)",
      "import(new URL(`./${name}.ts`, import.meta.url).href)",
      'import(new URL("./b.ts", import.meta.url).href.replace("b", name))',
    ]) {
      expect(runtimeImports(computed)).toEqual([undefined]);
    }
  });

  it("catch a temp-folder helper or its recipe however rustfmt wraps it", () => {
    for (const code of [
      "fn unique_tmp(name: &str) -> PathBuf {",
      'std::env::temp_dir().join(format!("x_{}_{}", std::process::id(), now.as_nanos()));',
      'let dir = std::env::temp_dir().join(format!(\n    "x_{}_{}",\n    std::process::id(),\n    SystemTime::now()\n        .duration_since(UNIX_EPOCH)\n        .unwrap()\n        .as_nanos()\n));',
    ]) {
      expect(OWN_TEMP_FOLDER.test(code)).toBe(true);
    }
    for (const code of [
      'let dir = unique_tmp("walk");',
      'std::env::temp_dir().join(format!("x_{}", std::process::id()));\nlet t = elapsed.as_nanos();',
    ]) {
      expect(OWN_TEMP_FOLDER.test(code)).toBe(false);
    }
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

  it("catch a Codecov upload in a job that runs a command or another action, or downloads into the checkout", () => {
    const workflow = (steps) =>
      `on: push\njobs: # comment\n  test:\n    defaults: { run: { shell: bash } }\n    steps:\n${steps}  other:\n    steps:\n      - run: ls\n`;
    const upload = "      - uses: codecov/codecov-action@abc\n";
    const download = (path) => `      - uses: actions/download-artifact@abc\n        with: { path: "${path}" }\n`;
    const temp = "${{ runner.temp }}";
    expect(unsafeUploaders(workflow(`      - uses: actions/checkout@abc\n${download(`${temp}/reports`)}${upload}`))).toEqual([]);
    expect(unsafeUploaders(workflow(`      # - run: pnpm install\n${upload}`))).toEqual([]);
    expect(unsafeUploaders(workflow(`      - run: pnpm install\n${upload}`))).toEqual(["test"]);
    // Commands a token job without the action may run, which beside it could reconfigure its git.
    for (const run of ["curl -o x https://x", `jq -r '"GIT_CONFIG_COUNT=1"' "$RUNNER_TEMP/r/x.json"`]) {
      expect(unsafeUploaders(workflow(`      - ${JSON.stringify({ run })}\n${upload}`)), run).toEqual(["test"]);
    }
    expect(unsafeUploaders(workflow(`      - uses: ./.github/actions/rust-setup\n${upload}`).replaceAll("\n", "\r\n"))).toEqual(["test"]);
    expect(unsafeUploaders(workflow("      - { uses: Codecov/Codecov-Action@abc }\n      - name: Test\n        run: cargo test\n"))).toEqual([
      "test",
    ]);
    // A job that reuses another's steps through a YAML alias.
    expect(unsafeUploaders(`jobs:\n  a:\n    steps: &s\n      - run: ls\n${upload}  b:\n    steps: *s\n`)).toEqual(["a", "b"]);
    for (const path of ["", ".", "${{ github.workspace }}", `${temp}/../work`]) {
      expect(unsafeUploaders(workflow(`${download(path)}${upload}`)), path).toEqual(["test"]);
    }
    expect(unsafeUploaders(workflow(`      - uses: actions/download-artifact@abc\n${upload}`))).toEqual(["test"]);
  });

  it("catch the Codecov token in a job that runs anything but curl and jq in bash", () => {
    const token = "${{ secrets.CODECOV_TOKEN }}";
    // Every workflow also calls a reusable one with the token, which has no steps of its own to check.
    const workflow = (step, top = "") =>
      `${top}jobs:\n  up:\n    steps:\n      - ${JSON.stringify(step)}\n  call:\n    uses: ./.github/workflows/x.yml\n    secrets: { CODECOV_TOKEN: "${token}" }\n`;
    const bash = (run) => workflow({ shell: "bash", env: { TOKEN: token }, run });
    const upload = [
      `body=$(jq -n '{a: 1} | .a')`,
      `url=$(curl --fail -H "Authorization: token $TOKEN" --data "$body" https://x | jq -er .url)`,
      "# The PUT: it's the stats",
      `curl --fail --globoff \\\n  --upload-file "$RUNNER_TEMP/s.json" "$url" # | sh`,
      `curl -H "X-Note: it's #1" https://x/a\\ b`,
    ].join("\n");
    expect(unsafeUploaders(bash(upload))).toEqual([]);
    expect(unsafeUploaders(workflow({ env: { TOKEN: token }, run: upload }))).toEqual(["up"]);
    for (const run of [
      "pnpm install",
      "curl -s https://x | sh",
      "url=$(node upload.mjs)",
      "curl https://x && ./upload",
      'curl "`node x`"',
      "FOO=1 make",
      "curl https://x; tar -x",
      "curl \\\n  https://x\nnpm ci",
      // A quote, a # or an escape that bash reads as text.
      "curl --data @<(node evil.js) https://x",
      `curl "x'"; node evil.js; jq "'"`,
      "curl \\'; node evil.js; jq \\'",
      'curl "a #" ; node evil.js',
      "# it's\nnode evil.js\njq '.x'",
      `curl -H "X-Note: it's $(node evil.js) and Bob's" https://x`,
      'curl -H "X-Run: #$(node evil.js)" https://x',
      // A value for the steps after this one, read from an artifact, or one GitHub writes into the script.
      'jq -r .e "$RUNNER_TEMP/bundle/x.json" >> "$GITHUB_ENV"',
      `jq -rn '"/tmp/x"' >> "$GITHUB_PATH"`,
      `jq -r '"n=\\(.n)"' "$RUNNER_TEMP/bundle/x.json" >> "$GITHUB_OUTPUT"`,
      `jq -rn '"n=x"' >> "$GITHUB_STATE"`,
      'curl -H "X: ${{ github.event.pull_request.title }}" https://x',
      // A config or program read from a file, which an artifact could be.
      'curl -K "$RUNNER_TEMP/bundle/x" https://x',
      "curl -sSK x https://x",
      "curl -Kx https://x",
      "curl -sSKx https://x",
      "curl -#K x https://x",
      "curl -sS1K x https://x",
      "curl --config=x https://x",
      "jq -f x",
      "jq -fr x",
      "jq --from-file x",
      "jq -L dir -n .",
      "jq -Ldir -n .",
      "jq --library-path dir -n .",
    ]) {
      expect(unsafeUploaders(bash(run)), run).toEqual(["up"]);
    }
    // The bundle analysis token as ci-build.yml once gave it to the build.
    const build = { uses: "tauri-apps/tauri-action@abc", env: { CODECOV_TOKEN: "${{ matrix.p == 'u' && secrets.CODECOV_TOKEN || '' }}" } };
    expect(unsafeUploaders(workflow(build))).toEqual(["up"]);
    expect(unsafeUploaders(workflow({ run: "pnpm build", shell: "bash" }, 'env: { T: "${{ secrets.codecov_token }}" }\n'))).toEqual(["up"]);
    expect(unsafeUploaders(workflow({ run: "pnpm build", env: { T: "${{ secrets['CODECOV_TOKEN'] }}" } }))).toEqual(["up"]);
    expect(unsafeUploaders(workflow({ run: "pnpm build", env: { T: "${{ toJSON(secrets) }}" } }))).toEqual(["up"]);
    expect(unsafeUploaders(workflow({ run: "pnpm build" }))).toEqual([]);
    const download = { uses: "actions/download-artifact@abc", with: { path: "dist" } };
    expect(unsafeUploaders(workflow(download, `env: { T: "${token}" }\n`))).toEqual(["up"]);
  });

  it("catch secrets inherited in quotes", () => {
    expect(['secrets: "inherit"', "secrets: 'inherit'", "secrets: inherit"].every((line) => INHERIT.test(line))).toBe(true);
    expect(INHERIT.test("secrets: inherited-token")).toBe(false);
  });

  it("flag a backticked path or relative link that does not exist", () => {
    expect(missingPaths("CLAUDE.md", "See `scripts/no-such-check.mjs` and [x](docs/gone.md).")).toEqual([
      "scripts/no-such-check.mjs",
      "docs/gone.md",
    ]);
    expect(missingPaths("CLAUDE.md", "[gates]: docs/no-such-gates.md")).toEqual(["docs/no-such-gates.md"]);
    expect(missingPaths(".claude/rules/x.md", "[rule](../../CLAUDE.md) and `scripts/risk-tier.mjs`")).toEqual([]);
  });

  it("catch an entry guard on any path but the real ones", () => {
    const real =
      "const entry = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : undefined;\n" +
      "if (entry === realpathSync(fileURLToPath(import.meta.url))) main();\n";
    expect(plainEntryGuard(real)).toBe(false);
    // Wrapped as Biome wraps it in an indented or longer line, with CRLF line ends.
    expect(plainEntryGuard(real.replace("entry = ", "entry =\n  ").replaceAll("\n", "\r\n"))).toBe(false);
    // The same guard in other shapes, beside the module's folder taken from its plain location.
    const self = "const self = realpathSync(fileURLToPath(import.meta.url));\n";
    for (const guard of [
      `${self}if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === self) main();`,
      real.replace("entry === realpathSync(fileURLToPath(import.meta.url))", "realpathSync(fileURLToPath(import.meta.url)) === entry"),
      real.replace("realpathSync(fileURLToPath(import.meta.url))", "realpathSync(import.meta.filename)"),
      real.replace("realpathSync(fileURLToPath(import.meta.url))", "realpathSync(url.fileURLToPath(import.meta.url))"),
      real.replaceAll("realpathSync(", "realpathSync.native("),
      real.replace("existsSync(process.argv[1])", "existsSync(process.argv[1] as string)").replace("realpathSync(process.argv[1])", "realpathSync(process.argv[1]!)"),
      `const HERE = path.dirname(fileURLToPath(import.meta.url));\n${real}`,
      `const root = fileURLToPath(new URL("..", import.meta.url));\n${real}`,
      `const u = "https://example.com//x"; // a link\n${real}`,
      // A regex literal holding `/*` or `//` opens no comment.
      `const trim = (p) => p.replace(/\\/*$/, "");\n${real}/** The end. */`,
      'main(process.argv.slice(2), new URL("./x.json", import.meta.url));',
      // A destructured slice reads the user's arguments, not the script's path, as does a script's own `argv`.
      "const [, output] = process.argv.slice(2);\nconst [binary, vault] = process.argv.slice(2);\nmain(output, binary, vault);",
      "function main(argv) {\n  const [command, file] = argv;\n  return run(command, file, argv[1]);\n}\nmain(process.argv.slice(2));",
      // Where `argv` is imported, another object's `argv` and a name that only ends in it are still not the script's path.
      'import { argv } from "node:process";\nconst cli = parse(argv.slice(2));\nmain(cli.argv[1]);',
      'import { argv } from "node:process";\nconst $argv = argv.slice(2);\nmain($argv[1]);',
    ]) {
      expect([guard, plainEntryGuard(guard)]).toEqual([guard, false]);
    }
    for (const guard of [
      "if (import.meta.url === pathToFileURL(process.argv[1]).href) main();",
      "if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();",
      "if (fileURLToPath(import.meta.url) === process.argv[1]) main();",
      "if (import.meta.filename === path.resolve(process.argv.at(1))) main();",
      "const own = pathToFileURL(process.argv[ 1 ]).href;\nif (import.meta.url === own) main();",
      // A real script path compared with the module's plain one, which keeps a link's path under --preserve-symlinks-main.
      real.replace("entry === realpathSync(fileURLToPath(import.meta.url))", "entry === fileURLToPath(import.meta.url)"),
      `${self}${real.replace("entry === realpathSync(fileURLToPath(import.meta.url))", "entry === (fileURLToPath(import.meta.url))")}`,
      `${self}if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();`,
      "const own = fileURLToPath(import.meta.url);\nif (realpathSync(process.argv[1]) === own) main();",
      // A plain alias of the module beside a real one, and the script's path compared as it is.
      `const ROOT = path.dirname(realpathSync(fileURLToPath(import.meta.url)));\nconst own = fileURLToPath(import.meta.url);\n${real.replace("entry === realpathSync(fileURLToPath(import.meta.url))", "entry === own")}`,
      `${self}if (process.argv[1] === self) main();`,
      `${self}if (process.argv[1] && existsSync(process.argv[1]) && process.argv[1] === self) main();`,
      `${self}if (self === process.argv[1] && existsSync(process.argv[1])) main();`,
      // A real script path compared with one built from the module's folder, the module's own path never made real.
      'const HERE = path.dirname(fileURLToPath(import.meta.url));\nif (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === path.join(HERE, "x.mjs")) main();',
      // The module's path compared with the script's, however that was read.
      "const [script] = process.argv.slice(1);\nif (import.meta.filename === script) main();",
      "const [script] = process.argv.slice(1);\nif (script === (import.meta.filename)) main();",
      "const [script] = process.argv.slice(1);\nif ((import.meta.filename) === script) main();",
      "if (process.argv.includes(fileURLToPath(import.meta.url))) main();",
      "if (process.argv.indexOf(fileURLToPath(import.meta.url)) !== -1) main();",
      `${self}${real.replace("entry === realpathSync(fileURLToPath(import.meta.url))", "pathToFileURL(entry).href === import.meta.url")}`,
      // A `//` or `/*` in a string or a regex literal is no comment, so it hides nothing after it.
      'const u = "file:///x"; if (fileURLToPath(import.meta.url) === process.argv[1]) main();',
      "if (`file:///${process.argv[1]}` === import.meta.url) main();",
      'const trim = (p) => p.replace(/\\/*$/, "");\nif (import.meta.url === pathToFileURL(process.argv[1]).href) main();\n/** The end. */',
      "const re = /a\\/\\//; if (fileURLToPath(import.meta.url) === process.argv[1]) main();",
      "const re = /[/]\\/\\//; if (import.meta.url === pathToFileURL(process.argv[1]).href) main();",
      // Made real without finding it exists, so importing the script with a name that is no file (`-`) throws.
      `${self}if (process.argv[1] && realpathSync(process.argv[1]) === self) main();`,
      // The script's path read some other way.
      `import { argv } from "node:process";\n${self}if (argv[1] === self) main();`,
      `import { argv } from "node:process";\n${self}function isMain() {\n  return argv[1] === self;\n}\nif (isMain()) main();`,
      `import { argv } from "process";\n${self}if (argv[1] === self) main();`,
      `${self}if (process.argv?.[1] === self) main();`,
      `${self}if (process.argv.at(1) === self) main();`,
      `${self}if (process.argv?.at(1) === self) main();`,
      `${self}if (process.argv["1"] === self) main();`,
      `${self}if (process["argv"][1] === self) main();`,
      `const [, script] = process.argv;\n${self}if (script === self) main();`,
      `const [node, script] = process.argv;\n${self}if (node && script === self) main();`,
      `const { 1: script } = process.argv;\n${self}if (script === self) main();`,
      `import { argv } from "node:process";\nconst [, script] = argv;\n${self}if (script === self) main();`,
      // A plain guard beside a real one.
      `${real}if (import.meta.url === pathToFileURL(process.argv[1]).href) other();`,
    ]) {
      expect([guard, plainEntryGuard(guard)]).toEqual([guard, true]);
    }
    // A comment that names the plain form guards nothing.
    expect(plainEntryGuard("// was: import.meta.url === pathToFileURL(process.argv[1]).href\nmain();")).toBe(false);
    expect(plainEntryGuard("/* process.argv[1] */ main(process.argv.slice(2));")).toBe(false);
  });
});

describe("component tests", () => {
  // A shell button carries its label in `data-tip`, not `title`, so a lookup by title finds nothing and "it is not
  // there" always passes. A path, which file rows do keep in `title`, is fine.
  it("look a button up by its role, not by its title", () => {
    const byTitle = (text) => /ByTitle(?:<[^>]*>)?\(\s*(?:["'`](?!\/)|\/)/.test(text);
    expect(listed("src").filter((file) => /\.test\.tsx?$/.test(file) && byTitle(read(file)))).toEqual([]);
    expect(byTitle('screen.queryByTitle("New note")')).toBe(true);
    expect(byTitle("screen.queryByTitle<HTMLElement>(/new note/i)")).toBe(true);
    expect(byTitle('screen.getByTitle("/root/note.md")')).toBe(false);
  });
});

describe("the gates", () => {
  // CI's Lint job fails on warnings; a local gate that passes them sends red PRs.
  it("fail on Biome warnings, as CI does", () => {
    const { scripts } = JSON.parse(read("package.json"));
    expect([scripts.check, scripts.lint].filter((script) => !script.includes("--error-on-warnings"))).toEqual([]);
  });
});
