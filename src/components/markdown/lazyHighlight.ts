import type { Options } from "react-markdown";
import { trackPluginLoad } from "@/lib/markdown/pluginLoads";

type RehypePlugin = NonNullable<Options["rehypePlugins"]>[number];

// Cheap detector — false positives just mean highlight.js loads when it didn't
// have to. Matches any fenced code block (``` or ~~~) at the start of a line.
const CODE_BLOCK_PATTERN = /^(```|~~~)/m;

// Languages rendered by a component or core plugin (CSV tables, Mermaid
// diagrams, maps), so highlight.js must leave their code blocks untouched. Shared between
// the live viewer's hook and the headless site exporter.
export const HIGHLIGHT_OPTIONS = { plainText: ["mermaid", "csv", "tsv", "geojson", "topojson"] };

let highlightPromise: Promise<RehypePlugin> | null = null;

export function hasCodeBlock(content: string): boolean {
  return CODE_BLOCK_PATTERN.test(content);
}

export function loadHighlight(): Promise<RehypePlugin> {
  if (!highlightPromise) {
    highlightPromise = trackPluginLoad(
      import("rehype-highlight").then((mod) => mod.default as RehypePlugin),
    );
  }
  return highlightPromise;
}
