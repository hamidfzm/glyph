import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { build, type InlineConfig } from "vite";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

// The app's stylesheet, the plugins' own, and those of the libraries they load.
const STYLES = [
  "src/styles/app.css",
  "src/preview/preview.css",
  "src/web/web.css",
  ...readdirSync(path.join(ROOT, "src/plugins/core"), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".css"))
    .map((file) => `src/plugins/core/${file}`),
  "katex/dist/katex.min.css",
  "leaflet/dist/leaflet.css",
];

async function outputOf(config: InlineConfig) {
  const built = await build({ configFile: false, logLevel: "silent", root: ROOT, ...config });
  return (Array.isArray(built) ? built : [built]).flatMap((result) =>
    "output" in result ? result.output : [],
  );
}

/** One script for a page, from a module that imports the app's code by `@/`. */
export async function buildProbe(source: string): Promise<string> {
  const id = "virtual:probe";
  const chunks = await outputOf({
    resolve: { alias: { "@": path.join(ROOT, "src") } },
    plugins: [
      {
        name: "probe",
        resolveId: (asked) => (asked === id ? `\0${id}` : null),
        load: (asked) => (asked === `\0${id}` ? source : null),
      },
    ],
    build: {
      write: false,
      rollupOptions: { input: id, output: { format: "es", inlineDynamicImports: true } },
    },
  });
  const entry = chunks.find((chunk) => chunk.type === "chunk");
  if (entry?.type !== "chunk") throw new Error("the probe did not build");
  return entry.code;
}

/** Every stylesheet the app can load, built the way the app builds them. */
export async function buildAppCss(): Promise<string> {
  const files = await outputOf({
    plugins: [tailwindcss()],
    build: { write: false, rollupOptions: { input: STYLES } },
  });
  return files
    .map((file) => (file.fileName.endsWith(".css") && "source" in file ? String(file.source) : ""))
    .join("");
}
