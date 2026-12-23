import { SKIP, visit } from "unist-util-visit";
import type { TocEntry } from "@/hooks/useTableOfContents";
import { buildProcessor, buildRehypePlugins, type RemarkPlugins } from "./pipeline";
import { rehypeDepthLimit } from "./rehypeDepthLimit";

// Structural shape of the hast nodes this reads, as in `rehypeSourceLines`.
interface HastElement {
  type: string;
  tagName: string;
  properties: { id?: unknown; className?: unknown };
}

type Tree = Parameters<typeof visit>[0];

const HEADING_TAG = /^h[1-6]$/;

function textOf(element: HastElement): string {
  let text = "";
  visit(element as Tree, (node: { type: string; value?: string; tagName?: string }) => {
    if (node.type === "text") text += node.value;
    if (node.tagName === "br") text += " ";
  });
  return text.replace(/\s+/g, " ").trim();
}

// What the viewer keeps for screen readers alone, such as the footnotes label.
function isHidden(element: HastElement): boolean {
  const classes = element.properties.className;
  return Array.isArray(classes) && classes.includes("sr-only");
}

function renderedTree(markdown: string, remarkPlugins: RemarkPlugins): Tree | null {
  try {
    const processor = buildProcessor(remarkPlugins, [...buildRehypePlugins({}), rehypeDepthLimit]);
    return processor.runSync(processor.parse(markdown), markdown) as Tree;
  } catch {
    // Deep nesting is refused and a plugin may throw; the viewer is where that shows.
    return null;
  }
}

/**
 * The headings the viewer renders for `markdown`, read from the pipeline it
 * renders with. Rehype plugins run after the ids are set and are left out.
 */
export function markdownOutline(markdown: string, remarkPlugins: RemarkPlugins): TocEntry[] {
  const tree = renderedTree(markdown, remarkPlugins);
  if (!tree) return [];
  const entries: TocEntry[] = [];
  const ids = new Set<string>();
  visit(tree, "element", (element: HastElement) => {
    if (isHidden(element)) return SKIP;
    if (!HEADING_TAG.test(element.tagName)) return;
    const id = String(element.properties.id);
    // Raw HTML can repeat an id, and a link to it reaches the first heading only.
    if (ids.has(id)) return;
    ids.add(id);
    const text = textOf(element);
    if (id && text) entries.push({ id, text, level: Number(element.tagName.charAt(1)) });
  });
  return entries;
}
