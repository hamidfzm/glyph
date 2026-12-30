import { quoteChildren } from "./quoteChildren";

/**
 * A list item as its first line, a copy the caller may change, and the blocks
 * under it, in their order. An item of one paragraph and sub-lists, as most are,
 * keeps its line as the markup has it, line breaks included.
 */
export function listItemParts(li: Element): { line: Element; blocks: Element[] } {
  const blocks = quoteChildren(li);
  if (blocks.every((block, i) => block.matches(i === 0 ? "p, ul, ol" : "ul, ol"))) {
    const line = li.cloneNode(true) as Element;
    for (const child of Array.from(line.children)) if (child.matches("ul, ol")) child.remove();
    return { line, blocks: blocks.filter((block) => !block.matches("p")) };
  }
  const first = blocks[0].matches("p") ? blocks.shift()! : null;
  return { line: (first ?? li).cloneNode(first !== null) as Element, blocks };
}
