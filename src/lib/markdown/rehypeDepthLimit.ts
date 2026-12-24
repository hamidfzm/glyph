// How many levels deep a document may be mounted. Chromium's layout ends the
// page's process from 230 levels in the worst styles found, far sooner than of
// plain elements, and React overflows later. `rehypeLayoutLimit` drops those
// styles first, and src/test/e2e/nestingDepth.spec.ts mounts what is left at this
// depth in a real engine.
export const MAX_DEPTH = 160;

// What an embedded or previewed note is charged for the components mounted around it.
export const EMBED_DEPTH = 8;

// How deep a stack of hover previews gets before it counts against the next note.
// Twice the limit, so a link in a note at the limit previews another at the limit.
const FREE_STACK_DEPTH = 2 * MAX_DEPTH;

// Elements mounted with wrappers around them, by their component
// (CodeBlockComponent, TableComponent) or, for `<details>`, by the browser. Any
// other node is one level.
const MOUNTED_LEVELS = new Map([
  ["details", 3],
  ["pre", 2],
  ["table", 3],
]);

interface HastNode {
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

/**
 * Refuse a tree too deep to mount. React and the engine's layout both recurse
 * over what is mounted, and an overflow there is past every error boundary: it
 * freezes the window or ends its process. An error here is an ordinary one.
 *
 * Walks with a queue, since a recursive walk would overflow too. `start` is the
 * depth the tree is mounted at. Each embed placeholder is told the depth its
 * note will start at, so notes that embed each other share one limit.
 */
export function rehypeDepthLimit({ start = 0 }: { start?: number } = {}) {
  return (tree: unknown) => {
    const queue: [HastNode, number][] = [[tree as HastNode, start]];
    for (const [{ properties, children = [] }, depth] of queue) {
      if (depth > MAX_DEPTH) throw new Error(`Nested more than ${MAX_DEPTH} levels deep`);
      if (properties && "dataEmbedTarget" in properties) {
        properties.dataEmbedDepth = depth + EMBED_DEPTH;
      }
      for (const child of children) {
        queue.push([child, depth + (MOUNTED_LEVELS.get(child.tagName ?? "") ?? 1)]);
      }
    }
  };
}

/**
 * How deep in the React tree a preview opened from `link` is mounted, on top of the
 * previews `below` it. A preview is portaled to the body, so the DOM and its layout
 * start over there, but React still recurses through every note it is stacked on.
 */
export function previewStackDepth(link: Element, below: number): number {
  let depth = below + EMBED_DEPTH;
  for (let el = link.parentElement; el; el = el.parentElement) depth++;
  return depth;
}

/** The `start` of a note previewed at `stackDepth`. */
export function previewStart(stackDepth: number): number {
  return Math.max(0, stackDepth - FREE_STACK_DEPTH);
}
