import { quoteChildren } from "./quoteChildren";

/**
 * A list item as its first line, a copy the caller may change, and the blocks
 * under it. Paragraphs join in that line, ahead of the sub-lists, unless the
 * item holds another kind of block: then every block keeps its place.
 */
export function listItemParts(li: Element): { line: Element; blocks: Element[] } {
  const blocks = quoteChildren(li);
  if (blocks.every((block) => block.matches("p, ul, ol"))) {
    const line = li.cloneNode(true) as Element;
    for (const child of Array.from(line.children)) if (child.matches("ul, ol")) child.remove();
    return { line, blocks: blocks.filter((block) => !block.matches("p")) };
  }
  const first = blocks[0].matches("p") ? blocks.shift()! : null;
  return { line: (first ?? li).cloneNode(first !== null) as Element, blocks };
}
