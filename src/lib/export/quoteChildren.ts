const BLOCK =
  "p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre, hr, table, svg, " +
  "div, section, article, figure, nav, header, footer, main, details";

/**
 * A quote's children as blocks. Text and inline markup between them, which only
 * raw HTML puts there, is joined in paragraphs, so a styled word stays in its line.
 */
export function quoteChildren(quote: Element): Element[] {
  const blocks: Element[] = [];
  let line: Element | null = null;
  for (const node of Array.from(quote.childNodes)) {
    if (node.nodeType === 1 && (node as Element).matches(BLOCK)) {
      blocks.push(node as Element);
      line = null;
      continue;
    }
    if (!line) {
      const hasContent = node.nodeType === 1 || (node.nodeType === 3 && node.textContent!.trim());
      if (!hasContent) continue;
      line = document.createElement("p");
      blocks.push(line);
    }
    line.append(node.cloneNode(true));
  }
  return blocks;
}
