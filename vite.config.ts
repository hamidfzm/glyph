import { readFileSync } from "node:fs";
import path from "node:path";
import { codecovVitePlugin } from "@codecov/vite-plugin";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type UserConfig } from "vite";
import { devCsp } from "./src/lib/devCsp";

const host = process.env.TAURI_DEV_HOST;

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8"));

// Source-map upload is opt-in via the auth token (set in CI). Without it, the
// plugin is skipped entirely so local/dev builds are unaffected.
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;

// The one Sentry release name: the SDK reports it (via `define`) and the plugin
// attaches the build's commits to it. The plugin's default name is the git SHA.
const sentryRelease = `${pkg.name}@${pkg.version}`;

export default defineConfig(async ({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    // The dev server sends the Tauri config's devCsp with its pages: a desktop dev
    // window loads them from here, past the Tauri protocol that would attach it.
    devCsp(path.resolve(__dirname, "src-tauri")),
    // Bundle analysis, on in CI only. A dry run uploads nothing: the plugin writes the stats it would send to
    // dist/<bundle name>-esm-stats.json, and a CI job that builds nothing uploads them, so no package loaded
    // here ever sees the Codecov token. That one CI build's app carries the file too; a release sets no flag.
    codecovVitePlugin({
      enableBundleAnalysis: Boolean(process.env.CODECOV_BUNDLE_STATS),
      dryRun: true,
      bundleName: `${pkg.name}-frontend`,
      // A dry run sends none, though the plugin's log says otherwise.
      telemetry: false,
    }),
    // Uploads source maps to Sentry so production stack traces are readable.
    // Only active when SENTRY_AUTH_TOKEN is present; maps are deleted from the
    // bundle after upload so they never ship to users.
    ...(sentryAuthToken
      ? [
          sentryVitePlugin({
            org: "glyph-md",
            project: pkg.name,
            authToken: sentryAuthToken,
            telemetry: false,
            release: { name: sentryRelease },
            sourcemaps: {
              // The default globs absolute paths, whose Windows backslashes glob 15 reads as escapes, matching nothing.
              assets: ["./dist/**/*.js"],
              filesToDeleteAfterUpload: ["./dist/**/*.map"],
            },
          }),
        ]
      : []),
  ],
  // Expose package.json facts to the app: the plugin API ceiling, the Sentry release,
  // and the homepage the web viewer is served under.
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __SENTRY_RELEASE__: JSON.stringify(sentryRelease),
    __HOMEPAGE__: JSON.stringify(pkg.homepage),
  },
  // Source maps are only emitted when we're going to upload + delete them.
  build: {
    sourcemap: sentryAuthToken ? true : false,
    rollupOptions: {
      output: {
        // The `@d2lang/d2` browser build resolves to its own `index.js`, so
        // its lazy chunk would otherwise be named `index-<hash>.js` and collide
        // with the entry chunk in bundle-size diffs. Give it a stable name; it
        // stays lazy (only the dynamic import in the D2 core plugin's d2Render.ts
        // references it). The English dictionary's text would be `en-<hash>.js`,
        // which reads like a locale; it too stays lazy, behind its `load`.
        manualChunks(id) {
          if (id.includes("@d2lang/d2")) return "d2";
          if (/dictionary-en[\\/]en\.(aff|dic)\?raw$/.test(id)) return "dictionary-en";
        },
      },
    },
  },
  // Strip `console.*` and `debugger` from production bundles so diagnostic
  // logs added during debugging don't leak into shipped builds (and don't
  // weigh down the bundle). Dev builds keep them so the in-app DevTools
  // panel stays useful.
  esbuild: {
    drop: mode === "production" ? ["console", "debugger"] : [],
  },
  clearScreen: false,
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // Don't full-reload the dev webview when project content (Rust, demo
      // markdown, top-level docs) changes. Only source under `src/` and
      // editor config files should drive HMR. Without this, auto-save into
      // samples/README.md while testing wikilinks bounces the webview and
      // kills any in-flight UI state (autocomplete popup, cursor, etc.).
      // Anchored to the project root: a bare `**/.claude/**` would match the
      // checkout's own absolute path inside a `.claude/worktrees/` worktree
      // and silently ignore every file (dead HMR, stale transform cache).
      ignored: [
        path.resolve(__dirname, "src-tauri/**"),
        path.resolve(__dirname, "samples/**"),
        path.resolve(__dirname, "dist/**"),
        // A coverage run writes thousands of HTML reports; watching them
        // reload-storms the dev webview mid-session.
        path.resolve(__dirname, "coverage/**"),
        path.resolve(__dirname, ".github/**"),
        path.resolve(__dirname, ".claude/**"),
        path.resolve(__dirname, "docs/**"),
        "**/*.md",
      ],
    },
  },
}) satisfies UserConfig);
