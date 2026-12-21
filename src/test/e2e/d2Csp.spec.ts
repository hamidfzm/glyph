import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { runCspProbe, shippedCsp } from "./cspPage";

// Smoke test for D2 under the CSP: the D2 engine runs its WASM in a blob-URL
// worker, and WebKit enforces the page CSP inside that worker, so a script-src
// that blocks it fails every D2 render on Linux/macOS. This renders a real
// diagram with the real d2 bundle under the CSP read from tauri.conf.json.
// Since 0.3.0 the worker no longer calls `new Function(...)`, so it renders
// without 'unsafe-eval' too.

const d2Bundle = readFileSync(
  new URL("../../../node_modules/@d2lang/d2/dist/browser/index.js", import.meta.url),
  "utf-8",
);

const RUN_JS = `
import { D2 } from "/d2.js";
try {
  const d2 = new D2();
  // The default layout and ELK, which a document can pick and which older
  // D2 versions loaded with new Function(...).
  const sources = ["x -> y", "vars: { d2-config: { layout-engine: elk } }\\nx -> y"];
  const svgs = [];
  for (const source of sources) {
    const result = await d2.compile(source, { themeID: 0 });
    svgs.push(await d2.render(result.diagram, { ...result.renderOptions, noXMLTag: true }));
  }
  document.title = svgs.every((svg) => svg.includes("<svg")) ? "D2_OK" : "D2_FAIL: no svg in output";
} catch (err) {
  document.title = "D2_FAIL: " + (err instanceof Error ? err.message : String(err));
}
`;

function renderUnderCsp(page: Page, csp: string): Promise<string> {
  return runCspProbe(page, {
    csp,
    runJs: RUN_JS,
    files: { "/d2.js": { contentType: "text/javascript", body: d2Bundle } },
    titlePrefix: "D2_",
  });
}

test("D2 renders a diagram under the shipped CSP", async ({ page }) => {
  expect(await renderUnderCsp(page, shippedCsp)).toBe("D2_OK");
});

test("D2 renders a diagram under the shipped CSP without 'unsafe-eval'", async ({ page }) => {
  expect(shippedCsp).toContain(" 'unsafe-eval'");
  const withoutEval = shippedCsp.replace(" 'unsafe-eval'", "");
  expect(await renderUnderCsp(page, withoutEval)).toBe("D2_OK");
});

// Calibration: prove this harness actually enforces CSP in the D2 worker. If
// this stops failing, the positive tests above have gone vacuous. Both go,
// since 'unsafe-eval' also allows a WebAssembly compile.
test("the harness catches a CSP whose script-src cannot compile WebAssembly", async ({ page }) => {
  const withoutWasm = shippedCsp.replace(" 'wasm-unsafe-eval'", "").replace(" 'unsafe-eval'", "");
  expect(withoutWasm).not.toContain("eval'");
  // Failing for that reason, not another one.
  expect(await renderUnderCsp(page, withoutWasm)).toMatch(/^D2_FAIL: .*WebAssembly/);
});
