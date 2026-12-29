import { defineConfig, devices } from "@playwright/test";

// WebKit for the whole suite: it guards WebKit-specific behavior (WebKitGTK on
// Linux, WKWebView on macOS enforce the page CSP inside blob workers; Chromium
// does not, so it would pass even when the app is broken on WebKit platforms).
// The plugin sandbox's spec runs in Chromium too (WebView2 on Windows, the
// Android WebView): that engine sends a module import WebKit refuses. So does
// the nesting spec: its layout runs out of stack long before WebKit's. And so
// do the PDF capture's and the task list's: the two engines lay a line of
// mixed directions out differently, and each has drawn one wrong on its own.
// The table spec holds where each engine puts the space between cells.
// The dialog spec holds what each engine's own undo does to a covered editor.
// PLAYWRIGHT_CHROMIUM_CHANNEL=msedge (or chrome) runs that leg on an installed
// browser instead of Playwright's own Chromium.
export default defineConfig({
  testDir: "src/test/e2e",
  timeout: 120_000,
  projects: [
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    {
      name: "chromium",
      testMatch: [
        "sandboxFence.spec.ts",
        "nestingDepth.spec.ts",
        "pdfCapture.spec.ts",
        "taskList.spec.ts",
        "dialogEditing.spec.ts",
        "tableLayout.spec.ts",
      ],
      use: { ...devices["Desktop Chrome"], channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL },
    },
  ],
});
