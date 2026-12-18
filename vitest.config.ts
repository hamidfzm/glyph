import { readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8"));

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __SENTRY_RELEASE__: JSON.stringify(`${pkg.name}@${pkg.version}`),
    __HOMEPAGE__: JSON.stringify(pkg.homepage),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    environment: "happy-dom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    // Paths git can neither open nor create, so a test that runs git where the setup file
    // kept a hook's GIT_DIR or GIT_INDEX_FILE fails instead of acting on a real checkout.
    env: {
      GIT_DIR: path.resolve(__dirname, "package.json", ".git"),
      GIT_INDEX_FILE: path.resolve(__dirname, "package.json", "index"),
    },
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs"],
    reporters: process.env.CI
      ? ["default", ["junit", { outputFile: "junit-frontend.xml" }]]
      : ["default"],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/main.tsx",
        "src/preview/main.ts",
        "src/web/main.ts",
        "src/vite-env.d.ts",
        "src/test/**",
        "src/**/*.test.{ts,tsx}",
      ],
    },
  },
});
