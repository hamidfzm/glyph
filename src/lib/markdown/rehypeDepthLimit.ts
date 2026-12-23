// No ordinary document comes near it. A level can mount as three (a table and
// its two wrappers), and Chromium's layout ends the page's process from about
// 1,300, so this leaves room for both.
export const MAX_DEPTH = 256;

// What an embedded note is charged for the components mounted around it.
export const EMBED_DEPTH = 8;

interface HastNode {
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

/**
 * Refuse a tree too deep to mount. React and the engine's layout both recurse
 * over what is mounted, and an overflow there is past every error boundary: it
 * freezes the window or ends its process. An error here is an ordinary one.
 *
 * Walks level by level, since a recursive walk would overflow too. `start` is the depth the tree is mounted
 * at. Each embed placeholder is told the depth its note will start at, so notes
 * that embed each other share one limit.
 */
export function rehypeDepthLimit({ start = 0 }: { start?: number } = {}) {
  return (tree: unknown) => {
    let level = [tree as HastNode];
    for (let depth = start; level.length > 0; depth++) {
      if (depth > MAX_DEPTH) throw new Error(`Nested more than ${MAX_DEPTH} levels deep`);
      for (const { properties } of level) {
        if (properties && "dataEmbedTarget" in properties) {
          properties.dataEmbedDepth = depth + EMBED_DEPTH;
        }
      }
      level = level.flatMap((node) => node.children ?? []);
    }
  };
}
