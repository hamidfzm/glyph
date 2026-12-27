import { containsRtlText, isRtlText } from "@/lib/textDirection";

// html2canvas draws a run of text from the style of the element that holds it,
// and reads two things there that a document of mixed directions gets wrong:
// - `direction`. A block styled `unicode-bidi: plaintext` takes the direction of
//   its line from its text instead (a Persian heading in an English document),
//   and where the two differ a word is drawn a space off and a bracket the
//   wrong way round.
// - `letter-spacing`. Tracked text is drawn letter by letter, which takes the
//   letters of a joined script apart.
// A span with no `unicode-bidi` of its own moves nothing in a line, so one
// around such a run carries the right values to html2canvas.
export function prepareCaptureText(doc: Document, clone: HTMLElement): void {
  // The clone lives in html2canvas's iframe, which always has a window.
  const view = doc.defaultView!;
  const style = (el: Element) => view.getComputedStyle(el);
  const textsIn = (root: Element, enters: (el: Element) => boolean) => {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        // Never into a drawing, which can hold no span.
        const isEntered = (node as Element).localName !== "svg" && enters(node as Element);
        return isEntered ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_REJECT;
      },
    });
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    return texts;
  };
  // A block's own line: neither a box within it (inline math), nor text that
  // sets its direction apart (code, a block of its own).
  const isInLine = (el: Element) => {
    const { display, unicodeBidi } = style(el);
    return display === "inline" && unicodeBidi === "normal";
  };

  // All reads before any write, so the clone restyles once, not per run.
  const lineDirection = new Map<Text, string>();
  for (const block of [clone, ...clone.querySelectorAll("*")]) {
    if (style(block).unicodeBidi !== "plaintext") continue;
    const line = textsIn(block, isInLine);
    const direction = isRtlText(line.map((text) => text.data).join("")) ? "rtl" : "ltr";
    for (const text of line) lineDirection.set(text, direction);
  }
  const runs = textsIn(clone, () => true).flatMap((text) => {
    // A text node under the clone has a parent.
    const held = style(text.parentElement!);
    const direction = lineDirection.get(text) ?? held.direction;
    const isTracked = containsRtlText(text.data) && !["normal", "0px"].includes(held.letterSpacing);
    if (text.data.trim() === "" || (direction === held.direction && !isTracked)) return [];
    // Not inherited, and html2canvas draws a run's line from its own element.
    const { textDecorationLine, textDecorationColor } = held;
    return [{ text, direction, isTracked, textDecorationLine, textDecorationColor }];
  });

  for (const { text, direction, isTracked, textDecorationLine, textDecorationColor } of runs) {
    const span = doc.createElement("span");
    Object.assign(span.style, { direction, textDecorationLine, textDecorationColor });
    if (isTracked) span.style.letterSpacing = "0";
    text.replaceWith(span);
    span.append(text);
  }
}
