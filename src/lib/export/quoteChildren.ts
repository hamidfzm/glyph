import { CONTAINER_TAGS } from "./containerTags";

const BLOCK = [
  "p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre, hr, table, svg, summary, figcaption",
  ...CONTAINER_TAGS,
].join();

/**
 * The children of a quote, or of a wrapper in one, as blocks. Text and inline
 * markup between them, which only raw HTML puts there, is joined in paragraphs,
 * so a styled word stays in its line. `alsoBlock` selects what else the writer
 * cannot put in a line.
 */
export function quoteChildren(quote: Element, alsoBlock?: string): Element[] {
  const selector = alsoBlock ? `${BLOCK},${alsoBlock}` : BLOCK;
  const blocks: Element[] = [];
  let line: Element | null = null;
  for (const node of Array.from(quote.childNodes)) {
    if (node.nodeType === 1 && (node as Element).matches(selector)) {
      blocks.push(node as Element);
      line = null;
      continue;
    }
    if (!line) {
      const hasContent = node.nodeType === 1 || (node.nodeType === 3 && node.textContent!.trim());
      if (!hasContent) continue;
      line = quote.ownerDocument.createElement("p");
      blocks.push(line);
    }
    line.append(node.cloneNode(true));
  }
  return blocks;
}
