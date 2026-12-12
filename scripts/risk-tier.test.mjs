import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  baseOption,
  classify,
  commandDoors,
  cspTests,
  invariantOwners,
  mutationScope,
  ONE_WAY_DOORS,
  parseNameStatus,
  ROOT,
  RUBRICS,
  riskTier,
  tierFrom,
} from "./risk-tier.mjs";

const read = (file) => readFileSync(path.join(ROOT, file), "utf8");
const owners = invariantOwners(read("docs/engineering-invariants.md"));
const doors = [...owners, ...ONE_WAY_DOORS];
const tierOf = (...files) => classify(files.map((file) => ({ status: "M", file })), doors).tier;

/**
 * A Rust file's shipped code: above its first test module block, past any one-line `#[cfg(test)] mod x;`
 * declaration. A test-only item above that block does not end it (review of #1130).
 */
const shippedRust = (text) => text.replace(/#\[cfg\(test\)\]\s*mod \w+;/g, "").split(/#\[cfg\(test\)\]\s*mod\s+\w+\s*\{/)[0];
// A builder or navigation that loads a page into a native webview.
const LOADS =
  /WebviewWindowBuilder|WebviewBuilder|WebviewWindow::builder|WebviewUrl|\.navigate\(|NavigateToString|loadHTMLString|loadFileURL/;
// Comments a specifier may hide behind.
const COMMENTS = String.raw`(?:/\*(?:[^*]|\*(?!/))*\*/\s*|//[^\n]*\n\s*)*`;
// The renderers and sanitizers themselves, or a path inside one, in any quote.
const LIBRARY = String.raw`["'\`](?:react-markdown|rehype-sanitize|rehype-stringify|rehype-raw|dompurify)(?:/[^"'\`\n]*)?["'\`]`;
// Any import or re-export form of one, wrapped or not, but not one of its types alone, and any worker,
// whose script can render where no import shows it.
const RENDERS = new RegExp(
  [
    String.raw`^import (?!type\b)[^;]*?\bfrom\s*${COMMENTS}${LIBRARY}`,
    String.raw`^export [^;]*?\bfrom\s*${COMMENTS}${LIBRARY}`,
    String.raw`\bimport\s*${COMMENTS}\(\s*${COMMENTS}${LIBRARY}`,
    String.raw`renderPageHtml\(`,
    String.raw`\bnew\s+(?:Shared)?Worker\s*\(`,
  ].join("|"),
  "m",
);

describe("risk tier", () => {
  it("is T0 for docs and tests alone, and for an empty diff", () => {
    expect(tierOf()).toBe(0);
    expect(tierOf("README.md", "docs/architecture.md", "src/lib/wordCount.test.ts", "src/test/e2e/new.spec.ts")).toBe(0);
    expect(tierOf("src-tauri/src/menu/tests.rs", "docs/assets/demo.gif", "samples/README.md")).toBe(0);
  });

  it("is T1 for code users reach, a deleted test, and the rubrics", () => {
    expect(tierOf("src/components/layout/StatusBar.tsx")).toBe(1);
    expect(classify([{ status: "D", file: "src/lib/linkCodec.test.ts" }], doors).tier).toBe(1);
    expect(tierOf("docs/engineering-invariants.md")).toBe(1);
    expect(tierOf(".claude/agents/verifier.md")).toBe(1);
    expect(tierOf(".claude/commands/verify.md")).toBe(1);
    expect(tierOf(".claude/commands/ship.md")).toBe(1);
    // A command's or skill's front matter grants its agent tools, which a docs change could widen (review of #1130).
    expect(tierOf(".claude/commands/implement.md")).toBe(1);
    expect(tierOf(".claude/skills/run-glyph/SKILL.md")).toBe(1);
    expect(tierOf(".claude/rules/verification.md")).toBe(1);
    expect(tierOf("CLAUDE.md")).toBe(1);
    expect(tierOf("docs/corrections.md")).toBe(1);
    expect(tierOf("scripts/corrections.test.mjs")).toBe(1);
  });

  it("is T2 for an invariant owner and for a one-way door below a listed folder", () => {
    expect(tierOf("README.md", "src/hooks/useDocumentSave.ts")).toBe(2);
    expect(tierOf("src-tauri/src/commands/file.rs")).toBe(2);
    expect(tierOf(".github/workflows/release.yml")).toBe(2);
    expect(tierOf("src-tauri/capabilities/default.json")).toBe(2);
    expect(tierOf("scripts/risk-tier.mjs")).toBe(2);
    expect(tierOf("scripts/check-pr-body.mjs")).toBe(2);
    expect(tierOf("src/components/markdown/sanitizeSchema.ts")).toBe(2);
    expect(tierOf("src-tauri/sentry.json")).toBe(2);
    expect(tierOf("src/lib/sentry.ts")).toBe(2);
    expect(tierOf("DONATE.md", "docs/assets/donate/tron-usdt.svg")).toBe(2);
    expect(tierOf(".github/FUNDING.yml")).toBe(2);
  });

  // The test pattern matched any ".test." name, so these were T0 (code review of #1130).
  it("keeps a door named like a test a door, unless it is a source test", () => {
    expect(tierOf(".github/workflows/nightly.test.yml")).toBe(2);
    expect(tierOf("src-tauri/capabilities/default.test.json")).toBe(2);
    expect(tierOf(".github/actions/app-smoke/index.test.mjs")).toBe(2);
    expect(tierOf("src-tauri/src/sync/git/tests.rs", "src/lib/plugins/sandbox/sandbox.test.ts")).toBe(1);
  });

  // The sanitizer's own test and the sync symlink cases could be gutted at T0 (review of #1130).
  it("makes the test of a one-way door or an owner T1, and leaves other tests T0", () => {
    const tested = (file) => classify([{ status: "M", file }], doors).reasons[0];
    expect(tested("src/components/markdown/sanitizeSchema.test.tsx")).toMatchObject({
      tier: 1,
      why: "tests a one-way door (Markdown sanitizer (INV-5))",
    });
    expect(tested("src/lib/telemetry.test.ts").tier).toBe(1);
    expect(tested("src/hooks/useWindowClose.test.ts").tier).toBe(1);
    expect(tested("src/hooks/useTabs.closing.test.tsx").tier).toBe(1);
    expect(tested("src-tauri/src/commands/plugins/tests.rs").tier).toBe(1);
    expect(tested("src-tauri/src/sync/settings_repo/tests.rs").tier).toBe(1);
    expect(tested("src/lib/plugins/sandbox/protocol.test.ts").tier).toBe(1);
    // A tests.rs beside an owner file, not under a door folder.
    expect(tested("src-tauri/src/windows/tests.rs")).toMatchObject({ tier: 1, why: "tests a one-way door (INV-3 owner)" });
    expect(tested("src/hooks/useTabsExtra.test.ts").tier).toBe(0);
    expect(tested("src/components/layout/StatusBar.test.tsx").tier).toBe(0);
  });

  // Gutting an assertion in one of these at T0 kept an old proof current (review of #1130).
  it("makes a test the invariants doc or the ledger cites T1, read at the fork and now", () => {
    const texts = {
      "docs/engineering-invariants.md": read("docs/engineering-invariants.md"),
      "docs/corrections.md": read("docs/corrections.md"),
    };
    const now = (file) => texts[file] ?? "";
    const edit = (file) => [{ status: "M", file }];
    expect(tierFrom(edit("src/hooks/useWriteQueue.test.ts"), () => "", now).tier).toBe(1);
    expect(tierFrom(edit("src/lib/autoSaveDocuments.test.ts"), () => "", now).reasons[0].why).toMatch(/cite/);
    expect(tierFrom(edit("src/lib/autoSaveDocuments.test.ts"), now, () => "").reasons[0].why).toMatch(/cite/);
    const ledgerOnly = (file) => (file === "docs/corrections.md" ? texts[file] : "");
    expect(tierFrom(edit("scripts/risk-tier.test.mjs"), ledgerOnly, () => "").tier).toBe(1);
    // A test only the ledger cites, testing no door, is T1 for the citation alone (review of #1130).
    expect(tierFrom(edit("src/test/app/driveState.test.ts"), ledgerOnly, () => "").reasons[0].why).toMatch(/cite/);
    expect(tierFrom(edit("src/lib/wordCount.test.ts"), now, now).tier).toBe(0);
  });

  it("keeps an owner the base named, after the change drops it", () => {
    const doc = (owner) => `### INV-1: Edits survive\n- Owners: \`${owner}\`\n`;
    const atFork = (file) => (file === "docs/engineering-invariants.md" ? doc("src/hooks/useSaver.ts") : "");
    const now = (file) => (file === "docs/engineering-invariants.md" ? doc("src/hooks/useOther.ts") : "");
    const { tier, reasons } = tierFrom([{ status: "M", file: "src/hooks/useSaver.ts" }], atFork, now);
    expect(tier).toBe(2);
    expect(reasons[0].why).toBe("INV-1 owner");
    expect(tierFrom([{ status: "M", file: "src/hooks/useOther.ts" }], atFork, now).tier).toBe(2);
    // Dropping it alone lowered every later change to that file to T1 (review of #1130).
    const dropping = tierFrom([{ status: "M", file: "docs/engineering-invariants.md" }], atFork, now);
    expect(dropping.tier).toBe(2);
    expect(dropping.reasons).toContainEqual({
      file: "docs/engineering-invariants.md",
      tier: 2,
      why: "drops src/hooks/useSaver.ts (INV-1 owner)",
    });
    expect(tierFrom([{ status: "M", file: "docs/engineering-invariants.md" }], atFork, atFork).tier).toBe(1);
  });

  it("covers every Tauri config, since the platform ones merge over the main one", () => {
    const configs = readdirSync(path.join(ROOT, "src-tauri")).filter((file) => /^tauri.*\.conf\.json$/.test(file));
    expect(configs.length).toBeGreaterThan(1);
    for (const file of configs) expect(tierOf(`src-tauri/${file}`)).toBe(2);
    expect(tierOf("src-tauri/tauri.linux.conf.json")).toBe(2);
    expect(tierOf("src-tauri/nested/tauri.conf.json")).toBe(1);
  });

  // A shared helper changes what every test that runs it proves (review of #1130).
  it("treats a helper or fixture tests share as code, and a doc under a door as the door", () => {
    expect(tierOf("src/test/tabsHarness.ts")).toBe(1);
    expect(tierOf("src-tauri/src/vault/test_support.rs")).toBe(1);
    expect(tierOf(".github/workflows/README.md")).toBe(2);
    expect(tierOf("src-tauri/capabilities/README.md")).toBe(2);
    // The dead-end vault the INV-7 cases read was T0 as a doc, even deleted.
    expect(tierOf("src-tauri/fixtures/vault/Broken.md")).toBe(1);
    expect(classify([{ status: "D", file: "src/test/app/fixtures/alpha.md" }], doors).tier).toBe(1);
  });

  // A urlTransform or a dropped sanitizer in MarkdownContent.tsx was only T1 (review of #1130).
  it("makes every file that turns Markdown into HTML T2", () => {
    const renders = RENDERS;
    const rendering = execFileSync("git", ["grep", "-lE", "react-markdown|rehype-|dompurify|renderPageHtml|new (Shared)?Worker", "--", "src"], {
      cwd: ROOT,
      encoding: "utf8",
    })
      .split("\n")
      .filter((file) => file && !/\.(test|spec)\./.test(file))
      .filter((file) => renders.test(read(file)));
    expect(rendering).toEqual(
      expect.arrayContaining([
        "src/lib/markdown/pipeline.ts",
        "src/components/markdown/MarkdownContent.tsx",
        "src/preview/renderPreview.ts",
        "src/plugins/core/mermaid/mermaidRender.ts",
      ]),
    );
    expect(rendering.filter((file) => tierOf(file) !== 2)).toEqual([]);
    for (const line of [
      'import ReactMarkdown, { type Components } from "react-markdown";',
      'import * as DOMPurify from "dompurify";',
      'import { defaultSchema } from "rehype-sanitize";',
      'const Markdown = lazy(() => import("react-markdown"));',
      'const purify = () => import(/* @vite-ignore */ "dompurify");',
      'const purify = () => import (\n  "dompurify"\n);',
      'const purify = () =>\n  import(\n    // loaded on first paste\n    "dompurify"\n  );',
      'import ReactMarkdown, {\n  type Components,\n  type ExtraProps,\n} from "react-markdown";',
      'export { default as Markdown } from "react-markdown";',
    ]) {
      expect(renders.test(line)).toBe(true);
    }
    expect(renders.test('import type { Options } from "react-markdown";')).toBe(false);
    expect(renders.test('import(/* a */ "./other"); /* b */ "dompurify";')).toBe(false);
    expect(renders.test('import type {\n  Options,\n} from "react-markdown";\nimport x from "y";')).toBe(false);
  });

  // The image and media files that pass a document's src on, and the native preview hosts, were T1 (review of #1130).
  it("makes every file that resolves a document's asset, or hosts or guards its page, T2", () => {
    const grep = (pattern, ...paths) =>
      execFileSync("git", ["grep", "-lE", pattern, "--", ...paths], { cwd: ROOT, encoding: "utf8" })
        .split("\n")
        .filter((file) => file && !/\.(test|spec)\.|(^|\/)tests\.rs$/.test(file));
    const resolving = grep('from "[^"]*/(resolveAssetRef|useAssetRef|useImageSource)"', "src");
    expect(resolving).toEqual(expect.arrayContaining(["src/components/markdown/MarkdownImage.tsx", "src/hooks/useAssetRef.ts"]));
    // Where a native webview loads the page, guards its navigation or blocks its requests.
    const guards = [
      "on_navigation|on_new_window|on_web_resource_request",
      "NavigationStarting|NewWindowRequested|SetVirtualHostNameToFolderMapping|WebResourceRequested",
      "WKURLSchemeHandler|setURLSchemeHandler|decidePolicyFor|WKContentRuleList|navigationDelegate",
    ];
    // A builder or navigation that loads a page, above the file's first test module (review of #1130).
    const loads = LOADS;
    const shipped = (file) => shippedRust(read(file));
    const loading = grep(loads.source, "src-tauri").filter((file) => loads.test(shipped(file)));
    expect(loading).toEqual(expect.arrayContaining(["src-tauri/src/windows_runtime.rs"]));
    const hosting = [...grep(guards.join("|"), "src-tauri"), ...loading];
    expect(hosting).toEqual(
      expect.arrayContaining([
        "src-tauri/src/navigation_runtime.rs",
        "src-tauri/crates/preview-handler/src/webview.rs",
        "src-tauri/macos/quicklook/PreviewViewController.swift",
      ]),
    );
    expect([...resolving, ...hosting].filter((file) => tierOf(file) !== 2)).toEqual([]);
  });

  // Grants minted in setup.rs, the MCP server and launch handling were T1 (review of #1130).
  it("makes every Rust file that mints a grant outside its tests T2", () => {
    // Every grants.rs function that mints one: a grant_ or allow_asset_ one, or one that calls self.grant_.
    // Read down to its test module too, so a test-only item cannot hide a minter below it (review of #1132).
    const registry = shippedRust(read("src-tauri/src/grants.rs"));
    const minters = registry
      .split(/\bpub fn /)
      .slice(1)
      .filter((body) => /^(grant_|allow_asset_)/.test(body) || /self\.grant_\w+\(/.test(body.split(/\n {4}pub fn |\n}\n/)[0]))
      .map((body) => body.match(/^\w+/)[0]);
    expect(minters).toEqual(expect.arrayContaining(["grant_workspace", "seed_from_settings_json", "allow_asset_dir"]));
    const mints = new RegExp(`\\b(${minters.join("|")})\\(|asset_protocol_scope\\(\\)`);
    const shipped = (file) => shippedRust(read(file));
    const minting = execFileSync("git", ["grep", "-lE", mints.source, "--", "src-tauri/src"], { cwd: ROOT, encoding: "utf8" })
      .split("\n")
      .filter((file) => file && !/(^|\/)(tests|test_support)\.rs$/.test(file))
      .filter((file) => mints.test(shipped(file)));
    expect(minting).toEqual(
      expect.arrayContaining([
        "src-tauri/src/setup.rs",
        "src-tauri/src/windows_runtime.rs",
        "src-tauri/src/mcp/mod.rs",
        "src-tauri/src/mcp/session.rs",
      ]),
    );
    expect(minting.filter((file) => tierOf(file) !== 2)).toEqual([]);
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
    const inTests = [{ status: "M", file: "src-tauri/src/sync/git/evil/tests.rs" }];
    expect(classify(inTests, [...doors, ...commandDoors(inTests, () => "#[tauri::command]")]).tier).toBe(2);
    // Registering an existing command exposes it as surely as defining one.
    expect(read("src-tauri/src/lib.rs")).toContain("generate_handler!");
    expect(tierOf("src-tauri/src/lib.rs")).toBe(2);
    const imported = [{ status: "M", file: "src-tauri/src/menu_runtime/apply.rs" }];
    expect(commandDoors(imported, () => "use tauri::command;\n#[command]\nfn apply() {}")).toHaveLength(1);
  });

  it("reads commands and the mutation scope as the base had them too", () => {
    const changes = [{ status: "M", file: "src-tauri/src/menu_runtime/apply.rs" }];
    const atFork = (file) =>
      ({
        "src-tauri/src/menu_runtime/apply.rs": "#[tauri::command]\nfn apply() {}",
        "src-tauri/.cargo/mutants.toml": 'examine_globs = ["src/menu_runtime/apply.rs"]',
      })[file] ?? "";
    const result = tierFrom(changes, atFork, () => "");
    expect(result.tier).toBe(2);
    expect(result.mutants).toEqual(["src-tauri/src/menu_runtime/apply.rs"]);
    // And as the change has them.
    const added = tierFrom(changes, () => "", atFork);
    expect(added.tier).toBe(2);
    expect(added.mutants).toEqual(["src-tauri/src/menu_runtime/apply.rs"]);
  });

  // Gaps a fresh review of #1130 found in the tier itself and in the audits above.
  it("reads a Rust file's shipped code down to its test module, past a test-only item", () => {
    const file = [
      "fn open() {}",
      "#[cfg(test)]",
      "pub fn test_only() {}",
      "#[cfg(test)] mod fixtures;",
      "fn preview() { WebviewWindowBuilder::new(); }",
      "#[cfg(test)]",
      "mod tests {",
      "  fn builds() { WebviewUrl::App(); }",
      "}",
    ].join("\n");
    expect(shippedRust(file)).toContain("WebviewWindowBuilder::new()");
    expect(shippedRust(file)).not.toContain("WebviewUrl::App()");
    expect(shippedRust("#[cfg(test)]\nmod tests {\n  fn a() {}\n}")).toBe("");
  });

  it("sees a page loaded through WebviewWindow::builder or a navigate call", () => {
    expect(LOADS.test('let window = WebviewWindow::builder(app, "preview", url);')).toBe(true);
    expect(LOADS.test("webview.navigate(url)?;")).toBe(true);
    expect(LOADS.test("let label = window.label();")).toBe(false);
  });

  it("sees every form of importing a renderer or sanitizer, and a worker", () => {
    for (const line of [
      "import DOMPurify from 'dompurify';",
      'import purify from "dompurify/dist/purify.es.mjs";',
      'const purify = () => import /* c */ ("dompurify");',
      'import DOMPurify from /* the sanitizer */ "dompurify";',
      'import DOMPurify from\n  "dompurify";',
      "const purify = () => import(`dompurify`);",
      "const worker = new Worker(new URL(\"./render.worker.ts\", import.meta.url));",
    ]) {
      expect([line, RENDERS.test(line)]).toEqual([line, true]);
    }
    expect(RENDERS.test("import type { Config } from 'dompurify';")).toBe(false);
    expect(RENDERS.test('import { sanitize } from "./dompurifyNotes";')).toBe(false);
  });

  it("sees a Tauri command attribute written as a path", () => {
    const changes = [{ status: "M", file: "src-tauri/src/commands/new.rs" }];
    for (const attribute of [
      "#[::tauri::command]",
      "#[tauri :: command]",
      "#[ tauri::command(rename_all = \"snake_case\") ]",
      "# [tauri::command]",
      '#[cfg_attr(feature = "x", tauri::command)]',
    ]) {
      expect([attribute, commandDoors(changes, () => `${attribute}\nfn open() {}`)]).toEqual([
        attribute,
        [["src-tauri/src/commands/new.rs", "a Tauri command (INV-5)"]],
      ]);
    }
    expect(commandDoors(changes, () => "// tauri::command is how we register\nfn open() {}")).toEqual([]);
  });

  // Raised by the maintainer on #1132: what pins the CSP, what mounts HTML, and the rules agents follow.
  it("makes a test of the CSP and every rule file T1, and the export HTML mounts T2", () => {
    const tests = ["src/test/e2e/cspSurfaces.spec.ts", "src/test/e2e/d2Csp.spec.ts", "src/test/e2e/webViewer.spec.ts", "src/test/app/smoke.spec.ts"];
    const pinned = cspTests(tests.map((file) => ({ status: "M", file })), read);
    expect(pinned.sort()).toEqual([...tests].sort());
    for (const file of tests) {
      expect(classify([{ status: "M", file }], doors, [], [], pinned).reasons[0]).toMatchObject({ tier: 1, why: "tests the CSP" });
    }
    expect(cspTests([{ status: "M", file: "src/lib/linkCodec.test.ts" }], read)).toEqual([]);
    expect(cspTests([{ status: "M", file: "src/lib/csp.ts" }], () => "csp")).toEqual([]);
    // One that reaches the CSP only through the page helper's names, or names it in camel case (review of #1132).
    for (const text of ['import { runCspProbe, shippedCsp } from "./cspPage";', "const { contentSecurityPolicy } = config;"]) {
      expect(cspTests([{ status: "M", file: "src/test/e2e/fonts.spec.ts" }], () => text)).toEqual(["src/test/e2e/fonts.spec.ts"]);
    }
    expect(cspTests([{ status: "M", file: "src/lib/a.test.ts" }], () => "const cspell = 1; const scspx = 2;")).toEqual([]);
    // And the tier applies it, read at the fork and now (review of #1132).
    const edited = [{ status: "M", file: "src/test/e2e/fonts.spec.ts" }];
    const csp = (file) => (file === "src/test/e2e/fonts.spec.ts" ? 'import { shippedCsp } from "./cspPage";' : "");
    expect(tierFrom(edited, csp, () => "").reasons).toEqual([{ file: "src/test/e2e/fonts.spec.ts", tier: 1, why: "tests the CSP" }]);
    expect(tierFrom(edited, () => "", csp).tier).toBe(1);
    expect(tierOf(".claude/rules/frontend.md")).toBe(1);
    expect(tierOf(".claude/rules/security.md")).toBe(1);
    expect(tierOf("src/lib/export/pdf.ts")).toBe(2);
    expect(tierOf("src/lib/canvas/exportDoc.ts")).toBe(2);
  });

  it("reads a rename as a deletion and an addition, and a deleted test as T1, in a real repository", () => {
    const repo = mkdtempSync(path.join(os.tmpdir(), "risk-tier-"));
    const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: "pipe" });
    try {
      git("init", "-q", "-b", "main");
      git("config", "user.email", "test@example.com");
      git("config", "user.name", "Test");
      // Rename detection on, whatever the user's config, so the test fails without --no-renames (review of #1132).
      git("config", "diff.renames", "true");
      mkdirSync(path.join(repo, "src-tauri/capabilities"), { recursive: true });
      mkdirSync(path.join(repo, "src/lib"), { recursive: true });
      writeFileSync(path.join(repo, "src-tauri/capabilities/default.json"), `${JSON.stringify({ permissions: ["a", "b", "c"] })}\n`);
      writeFileSync(path.join(repo, "src/lib/words.test.ts"), 'it("counts", () => {});\n');
      git("add", ".");
      git("commit", "-q", "-m", "base");
      // Moved whole out of the door: as a rename, git prints three fields, and the pairs read lose a path.
      git("mv", "src-tauri/capabilities/default.json", "src-tauri/moved.json");
      git("commit", "-q", "-m", "move");
      expect(riskTier("main~1", repo).reasons).toEqual([
        { file: "src-tauri/capabilities/default.json", tier: 2, why: "Tauri permission grants" },
        { file: "src-tauri/moved.json", tier: 1, why: "reachable by users or contributors" },
      ]);
      git("rm", "-q", "src/lib/words.test.ts");
      git("commit", "-q", "-m", "drop test");
      expect(riskTier("main~1", repo).reasons).toEqual([{ file: "src/lib/words.test.ts", tier: 1, why: "deletes a test" }]);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("reads a real repository: untracked files count, and an unreadable base fails the run", () => {
    const repo = mkdtempSync(path.join(os.tmpdir(), "risk-tier-"));
    const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: "pipe" });
    try {
      git("init", "-q", "-b", "main");
      git("config", "user.email", "test@example.com");
      git("config", "user.name", "Test");
      mkdirSync(path.join(repo, "docs"));
      writeFileSync(path.join(repo, "docs/engineering-invariants.md"), "### INV-1: x\n- Owners: `src/save.ts`\n");
      git("add", ".");
      git("commit", "-q", "-m", "base");
      writeFileSync(path.join(repo, "new.ts"), "export {};\n");
      expect(riskTier("main", repo).reasons).toEqual([
        { file: "new.ts", tier: 1, why: "reachable by users or contributors" },
      ]);
      // A blob the clone cannot read, as a partial clone's failed fetch leaves it.
      const blob = git("rev-parse", "HEAD:docs/engineering-invariants.md").trim();
      unlinkSync(path.join(repo, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
      expect(() => riskTier("main", repo)).toThrow();
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  // A command outside src-tauri/src/commands/ (watcher.rs, sync/ops.rs) is as reachable as one inside it.
  it("finds every command in the app, whatever folder it is in", () => {
    const sources = execFileSync("git", ["ls-files", "-z", "src-tauri/src"], { cwd: ROOT, encoding: "utf8" })
      .split("\0")
      // A file the index still lists can be gone from disk, as under `git commit -a` after `rm`.
      .filter((file) => file.endsWith(".rs") && existsSync(path.join(ROOT, file)))
      .map((file) => ({ status: "M", file }));
    const found = commandDoors(sources, read);
    expect(found.map(([file]) => file)).toEqual(expect.arrayContaining(["src-tauri/src/watcher.rs", "src-tauri/src/commands/file.rs"]));
    const { reasons } = classify(sources.filter(({ file }) => found.some(([door]) => door === file)), [...doors, ...found]);
    expect(reasons.filter(({ tier }) => tier !== 2)).toEqual([]);
  });

  it("reads git's NUL-separated status, whatever the path holds", () => {
    expect(parseNameStatus("M\0src/caf\u00e9 notes.md\0D\0src/lib/a.test.ts\0M\0src/a\nb\tc.ts\0")).toEqual([
      { status: "M", file: "src/caf\u00e9 notes.md" },
      { status: "D", file: "src/lib/a.test.ts" },
      { status: "M", file: "src/a\nb\tc.ts" },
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
    // An Owners line reflowed into sub-bullets would drop its owners silently.
    const invariants = [...read("docs/engineering-invariants.md").matchAll(/^### (INV-\d+)/gm)].map(([, id]) => id);
    expect(invariants.length).toBeGreaterThan(6);
    const named = new Set(owners.map(([, why]) => why));
    expect(invariants.filter((id) => !named.has(`${id} owner`))).toEqual([]);
    expect(owners).toContainEqual(["src/hooks/useDocumentSave.ts", "INV-1 owner"]);
    expect(owners).toContainEqual(["src-tauri/src/grants.rs", "INV-5 owner"]);
    expect(owners.filter(([file]) => /\.test\./.test(file))).toEqual([]);
  });

  // "Markdown/link/image rendering components" and `settings_repo/tests.rs` were invisible to the script (review of #1130).
  it("names every owner and evidence file by a full path the script can read", () => {
    const lines = read("docs/engineering-invariants.md").split("\n");
    const files = (label) =>
      lines
        .filter((line) => line.startsWith(`- ${label}:`))
        .flatMap((line) => [...line.matchAll(/`([^`]+)`/g)].map(([, token]) => token))
        .filter((token) => /\.(rs|tsx?|mjs|json|toml|swift|entitlements)$|\/$/.test(token));
    const missing = (token) => !/^(src|src-tauri)\//.test(token) || (!token.includes("*") && !existsSync(path.join(ROOT, token)));
    // The script skips a glob owner, and a wrapped Owners line hides the rest of its owners (review of #1130).
    expect(files("Owners").filter((token) => token.includes("*") || missing(token))).toEqual([]);
    expect(files("Evidence").filter(missing)).toEqual([]);
    const wrapped = lines.filter((line, at) => line.startsWith("- Owners:") && !lines[at + 1]?.startsWith("- Evidence:"));
    expect(wrapped).toEqual([]);
  });

  // A renamed file would silently drop out of its tier.
  it("lists only paths that exist", () => {
    const scope = mutationScope(read("src-tauri/.cargo/mutants.toml"));
    expect(scope).toContain("src-tauri/src/grants.rs");
    const exists = (entry) => {
      if (!entry.includes("*")) return existsSync(path.join(ROOT, entry));
      const [before, after] = path.basename(entry).split("*");
      return readdirSync(path.join(ROOT, path.dirname(entry))).some((file) => file.startsWith(before) && file.endsWith(after));
    };
    expect([...doors.map(([entry]) => entry), ...RUBRICS].filter((entry) => !exists(entry))).toEqual([]);
    // The script matches the mutation scope exactly, so a glob there would list no file.
    expect(scope.filter((entry) => entry.includes("*") || !existsSync(path.join(ROOT, entry)))).toEqual([]);
  });
});

describe("risk tier, run as a command", () => {
  // Through a symlink, the main-module guard never matched, so it printed nothing and exited 0 (review of #1130).
  it.skipIf(process.platform === "win32")("prints the tier when run through a symlink", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "risk-tier-link-"));
    try {
      const link = path.join(dir, "tier.mjs");
      symlinkSync(path.join(import.meta.dirname, "risk-tier.mjs"), link);
      const run = spawnSync(process.execPath, [link, "--base", "HEAD"], { cwd: ROOT, encoding: "utf8" });
      expect(run.status).toBe(0);
      expect(run.stdout).toMatch(/^T[0-2]\n/);
      // Imported where the command line names no file, it runs nothing and throws nothing (review of #1132).
      const imported = spawnSync(process.execPath, ["--input-type=module", "-", "x"], {
        cwd: ROOT,
        encoding: "utf8",
        input: `await import(${JSON.stringify(path.join(import.meta.dirname, "risk-tier.mjs"))}); await import(${JSON.stringify(path.join(import.meta.dirname, "check-pr-body.mjs"))});`,
      });
      expect([imported.status, imported.stdout, imported.stderr]).toEqual([0, "", ""]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
