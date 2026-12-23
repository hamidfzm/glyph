// Where browsers stop nesting the HTML they parse, so no page is deeper.
export const MAX_DEPTH = 512;

interface HastNode {
  children?: HastNode[];
}

/**
 * Refuse a tree too deep to mount. React and the engine's layout both recurse
 * over what is mounted, and an overflow there is past every error boundary: it
 * freezes the window or ends its process. An error here is an ordinary one.
 *
 * Runs last, over what every other plugin made, and level by level, since a
 * recursive walk would overflow too.
 */
export function rehypeDepthLimit() {
  return (tree: unknown) => {
    let level = [tree as HastNode];
    for (let depth = 0; level.length > 0; depth++) {
      if (depth > MAX_DEPTH) throw new Error(`Nested more than ${MAX_DEPTH} levels deep`);
      level = level.flatMap((node) => node.children ?? []);
    }
  };
}
