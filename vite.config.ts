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
    codecovVitePlugin({
      enableBundleAnalysis: Boolean(process.env.CODECOV_TOKEN),
      bundleName: `${pkg.name}-frontend`,
      uploadToken: process.env.CODECOV_TOKEN,
      gitService: "github",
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
            sourcemaps: { filesToDeleteAfterUpload: ["./dist/**/*.map"] },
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
        // The `@terrastruct/d2` browser build resolves to its own `index.js`, so
        // its lazy chunk would otherwise be named `index-<hash>.js` and collide
        // with the entry chunk in bundle-size diffs. Give it a stable name; it
        // stays lazy (only the dynamic import in the D2 core plugin's d2Render.ts
        // references it). The English dictionary's text would be `en-<hash>.js`,
        // which reads like a locale; it too stays lazy, behind its `load`.
        manualChunks(id) {
          if (id.includes("@terrastruct/d2")) return "d2";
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
