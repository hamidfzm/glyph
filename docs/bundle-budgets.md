# Bundle Budgets

CI enforces gzip size budgets on the frontend bundle so size regressions fail a
PR instead of shipping silently. The gate is `scripts/check-bundle-size.mjs`,
run by the `Check bundle budgets` step of the `ubuntu-22.04` build leg after
the frontend is built; budgets live in [`bundle-budgets.json`](../bundle-budgets.json).

Run it locally against a fresh production build:

```bash
pnpm build && pnpm size:check
```

## What is measured

- **startup**: every asset referenced from `dist/index.html` (the entry script,
  stylesheets, and any modulepreloads). This is what every launch parses.
- **Named lazy chunks**: each `chunks` entry in `bundle-budgets.json` matches
  `dist/assets/` files by filename prefix and sums them. These load on first
  use of their feature, so their cost is first-use latency plus installer size.
- **Unbudgeted assets**: any other asset (chunk, stylesheet, font) above
  `unbudgetedChunkGzipLimit` fails the check. A new heavyweight dependency must
  get a stable chunk name (via `manualChunks` in `vite.config.ts` or its
  natural file name) and an explicit budget before it can merge. Use
  `manualChunks` only for a self-contained package like D2: a package that
  shares dependencies with other chunks drags them into the named chunk, and
  every chunk that needs them, startup included, then imports it statically.
  Name such a chunk by lazy-importing a local module that re-exports it, as
  `src/lib/sentry.ts` does.

Budgets are gzip bytes (gzip is what matters for install/transfer size; raw
sizes are recorded in the CI step summary for parse-cost context). Each budget
is the measured size plus roughly 10% headroom, so dependency bumps pass while
a feature accidentally landing in the wrong chunk does not.

`startup` is kept tighter, since every launch pays for it: raise it by 5,000 bytes at a time, to the first step that fits.

## What keeps startup small

The startup chunk is the markdown viewer shell: React, the remark/rehype
pipeline, the Tauri API glue, i18n, and the app shell components. Everything
optional loads on first use:

- Editor (CodeMirror) and the settings modals are `lazy()`
  components (`lazyEditor`, `lazySettings`,
  `lazyWorkspaceSettings`). The vim and VS Code keymaps load on top of the
  editor only when selected (`src/lib/editorKeymap.ts`), as the budgeted
  `vimKeymap-*` and `vscodeKeymap-*` chunks: a static import that pulls one
  back into the editor removes its chunk and fails the check.
- The prompt that lists the links a rename or move changes (`lazyRelinkConfirm`)
  loads the first time it is shown. The unsaved-changes prompt stays in the startup
  chunk: a window that closes must not wait for code to ask.
- The graph view, the notebook viewer and the canvas board are their core
  plugins' own chunks (`src/plugins/core/graph/`, `src/plugins/core/notebook/`,
  `src/plugins/core/canvas/`), fetched when the plugin loads.
- The AI chat panel (`lazyAIChatPanel`) loads on first open, and the AI
  providers, the assistant's tool loop and the code that runs its tool calls
  load on the first question (`useAIChat`). The plugin marketplace rides in the settings chunk as its
  Plugins tab.
- The workspace search (`lazyWorkspaceSearch`) and the in-app menu of Windows and Linux (`lazyAppMenu`, with the menu's definition) load on first open. The English settings text loads right after the first screen (`src/main.tsx`); the editor and Settings wait for it.
- The image, diagram and table viewer (`lazyLightbox`) loads on first open, and the export toasts (`lazyExportToasts`) on the first export.
- Syntax highlighting and the gemoji table load when a document first needs
  them (`lazyHighlight`, `lazyGemoji`), and so does KaTeX, through the math
  core plugin's lazy rehype contribution (`src/plugins/core/math/`).
- Maps load their engine and its stylesheet when a document first shows a
  valid map, and the TopoJSON converter when one is written as TopoJSON, through
  the maps core plugin (`src/plugins/core/maps/`).
- Spell check loads with the editor, and a language's dictionary text on its
  first check: for English, the `dictionary-en-*` chunk behind the English
  dictionary core plugin's `load`. The Hunspell engine that German's
  compound words need is a marketplace plugin, so it is not in the app.
- The Sentry SDK loads only after the production telemetry opt-in
  (`src/lib/telemetry.ts`); error reporting before that is a no-op by design.
  It loads through `src/lib/sentry.ts`, which re-exports only the calls
  telemetry makes, so the integrations it never enables (Session Replay,
  Feedback) tree-shake out of the `sentry-*` chunk.
- The export pipeline (`src/lib/export/*`) is reached only through dynamic
  imports in `useExport`, `usePrint`, `useCliExport`, `useExportSite`, and the
  plugin exporter runner, which keeps docx/epub/pdfmake/html2canvas out of
  startup entirely. pdfmake's Roboto faces ship as `Roboto-*.ttf` assets, read
  from the app's own origin on the first PDF export (`src/lib/export/pdfFonts.ts`),
  not as base64 inside the `pdfEngine-*` chunk.

When adding a feature, put its heavy dependencies behind one of these seams
(or a new `lazy()` wrapper following the same pattern). If startup legitimately
needs to grow, raise `startup` in `bundle-budgets.json` in the same PR and
explain why in the PR description.

## D2 delivery decision

`@d2lang/d2` (0.5.0) ships as a single 6.5 MB browser file with the WASM
compiler inlined (gzip ~4.9 MB). It also exports its worker script as
`./worker` and takes a `workerURL` option, but the WASM stays inlined in the
main file and is handed to the worker on start, so hosting the worker
ourselves would not shrink the chunk. Repackaging the WASM ourselves would
mean patching upstream's blob-worker bootstrap, which is CSP-sensitive (see the
WebKit smoke suite) and would break on every upgrade.

Accepted tradeoff: the chunk stays lazy behind `d2Render.ts` in the D2 core
plugin, so it is parsed only on the first D2 diagram render (never while the
plugin is off) and never touches startup; the cost that
remains is installer size. Revisit if upstream publishes a separable WASM
artifact; the budget pins today's size so an upstream regression is visible.

## Updating budgets

1. Build and measure: `pnpm build && pnpm size:check`.
2. If a group legitimately grew (new feature, dependency bump), set its budget
   to the new measured size plus ~10% (`startup`: the next step) and note the reason in the PR.
3. If a budgeted chunk disappeared or was renamed, update its `prefix`; the
   check fails loudly on prefixes that match nothing, so stale entries cannot
   linger.
