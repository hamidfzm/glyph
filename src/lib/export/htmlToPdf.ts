import type {
  Content,
  ContentOrderedList,
  ContentUnorderedList,
  TableCell,
} from "pdfmake/interfaces";
import { decodeSvgDataUrl } from "@/lib/svgDataUrl";
import { cellAlignment } from "./cellAlignment";
import { takeTaskBox } from "./checkboxes";
import { CONTAINER_TAGS } from "./containerTags";
import { decodeDataUri } from "./imageSize";
import { listItemParts } from "./listItemParts";
import { listStart } from "./listStart";
import { codeRuns, cssColorToHex, inlinePdf, LINK_COLOR } from "./pdfInline";
import { quoteChildren } from "./quoteChildren";
import { BODY_FONT_SIZE, CONTENT_HEIGHT, CONTENT_WIDTH, svgNode } from "./svgPdfNode";

const HEADING_SIZES: Record<string, number> = { h1: 24, h2: 20, h3: 16, h4: 14, h5: 12, h6: 11 };

const QUOTE_INDENT = 16;

function imageNode(el: Element, maxWidth: number): Content | null {
  const src = el.getAttribute("src") ?? "";
  // An SVG image (inlined by prepareContent as a data: URL) embeds as vectors.
  const svgMarkup = decodeSvgDataUrl(src);
  if (svgMarkup !== null) {
    const svgEl = new DOMParser().parseFromString(svgMarkup, "text/html").body.querySelector("svg");
    return svgEl ? svgNode(svgEl, maxWidth) : null;
  }
  const decoded = decodeDataUri(src);
  // pdfmake embeds PNG and JPEG, no other raster format.
  if (!decoded || (decoded.type !== "png" && decoded.type !== "jpg")) return null;
  // A capture carries its page width; any other image sizes by its pixels.
  const naturalWidth = Number(el.getAttribute("data-capture-width")) || decoded.width;
  // Taller than the page would be clipped, as for SVG (see svgNode).
  const fitHeightWidth = (CONTENT_HEIGHT * decoded.width) / Math.max(decoded.height, 1);
  const width = Math.min(naturalWidth, maxWidth, fitHeightWidth);
  return { image: src, width, margin: [0, 0, 0, 8] };
}

/** An image as a block of its own, or its description when it cannot be drawn. */
function imageBlock(el: Element, maxWidth: number): Content[] {
  const image = imageNode(el, maxWidth);
  if (image) return [image];
  // The line below a poster already says what its description does.
  const isPoster = el.closest(".markdown-media-fallback") !== null;
  const alt = isPoster ? "" : el.getAttribute("alt");
  return alt ? [{ text: alt, italics: true, margin: [0, 0, 0, 8] }] : [];
}

/** The image a paragraph holds and nothing else, the common `![](src)` case. */
function soleImage(el: Element): Element | null {
  const [child] = el.children;
  // textContent is never null for an element.
  const isAlone = el.children.length === 1 && !el.textContent!.trim();
  return isAlone && child.matches("img") ? child : null;
}

// A line of body text tall, so a page break never parts a box from its text.
const TASK_BOX_WIDTH = 13;
const taskBox = (isChecked: boolean) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TASK_BOX_WIDTH} 16.76">` +
  (isChecked
    ? `<rect x="0.5" y="2.5" width="8" height="8" rx="1.5" fill="${LINK_COLOR}"/>` +
      '<path d="M2.4 6.6 4 8.3 7 4.8" fill="none" stroke="#ffffff" stroke-width="1.2"/>'
    : '<rect x="0.5" y="2.5" width="8" height="8" rx="1.5" fill="none" stroke="#777777" stroke-width="0.8"/>') +
  "</svg>";

// What pdfmake moves a list's items in by: its widest marker, at least "9. ", in ems of Roboto.
function markerWidth(lastNumber: number): number {
  const digits = String(lastNumber).length;
  return BODY_FONT_SIZE * (0.52 + 0.562 * digits);
}

function listItems(listEl: Element, width: number): Content[] {
  const isBulleted = listEl.matches("ul");
  const listed = Array.from(listEl.children).filter((child) => child.matches("li"));
  const lastNumber = isBulleted ? 1 : listStart(listEl) + listed.length - 1;
  const itemWidth = Math.max(1, width - markerWidth(lastNumber));
  return listed.map((li) => {
    const { line, blocks } = listItemParts(li);
    const isChecked = takeTaskBox(line);
    // A picture that starts the item goes under its line, which can only describe one.
    const [start] = quoteChildren(line);
    const image = start && soleImage(start);
    if (image && imageNode(image, itemWidth)) {
      blocks.unshift(image);
      line.replaceChildren();
    }
    const isOutline = blocks.every((block) => block.matches("ul, ol"));
    const below = isOutline
      ? blocks.map((sublist) => listNode(sublist, itemWidth))
      : blocks.flatMap((block) => blocksForNode(block, itemWidth));
    // pdfmake draws a marker only on a line of text, so a drawing that starts an item needs one.
    let [first = {}] = below as { stack?: object[] }[];
    while (first.stack) [first = {}] = first.stack;
    const isDrawing = "svg" in first || "image" in first || "canvas" in first;
    const inline = inlinePdf(line);
    let text: Content = { text: isDrawing && inline.length === 0 ? "\u00a0" : inline };
    // The gap that follows any other paragraph; blocks of other kinds stay close to their line.
    const gap = blocks[0]?.matches("p") ? 8 : 0;
    if (gap) text = { ...text, margin: [0, 0, 0, gap] };
    // The box stands in the bullet's place, or after the number.
    const marker = isBulleted && isChecked !== null ? { listType: "none" } : {};
    if (isChecked !== null) {
      // The text clears the box by a margin, not a column: pdfmake sets a
      // number back by the margins of its item's first line alone.
      const box = { stack: [{ svg: taskBox(isChecked), width: TASK_BOX_WIDTH }], width: 0 };
      text = {
        columns: [box, { ...text, margin: [TASK_BOX_WIDTH, 0, 0, 0] }],
        margin: [isBulleted ? -TASK_BOX_WIDTH : 0, 0, 0, gap],
      };
    }
    if (blocks.length === 0) return { ...text, ...marker };
    return { stack: [text, ...below], ...marker };
  });
}

function listNode(el: Element, width: number): ContentOrderedList | ContentUnorderedList {
  const items = listItems(el, width);
  return el.matches("ol") ? { ol: items, start: listStart(el) } : { ul: items };
}

function tableNode(el: Element): Content {
  const rows = Array.from(el.querySelectorAll("tr"));
  const body: TableCell[][] = [];
  let headerRows = 0;
  rows.forEach((tr, i) => {
    const cells = Array.from(tr.children).filter((c) => /^(td|th)$/i.test(c.tagName));
    if (cells.length === 0) return;
    const isHeader = cells.every((c) => c.tagName.toLowerCase() === "th");
    if (isHeader && i === 0) headerRows = 1;
    body.push(
      cells.map((cell) => ({
        text: inlinePdf(cell),
        bold: isHeader,
        alignment: cellAlignment(cell),
      })),
    );
  });
  // pdfmake throws on a row shorter than the others, as merged cells leave, and on no row.
  if (body.length === 0) body.push([]);
  const columns = Math.max(1, ...body.map((row) => row.length));
  for (const row of body) while (row.length < columns) row.push({ text: "" });
  return {
    table: { headerRows, widths: Array.from({ length: columns }, () => "*"), body },
    layout: "lightHorizontalLines",
    margin: [0, 0, 0, 8],
  };
}

/** `width` is what a block has of the page: less inside a quote or a list. */
function blocksForNode(node: Node, width = CONTENT_WIDTH): Content[] {
  if (node.nodeType === 3) {
    const text = (node as Text).data.trim();
    return text ? [{ text, margin: [0, 0, 0, 8] }] : [];
  }
  if (node.nodeType !== 1) return [];
  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  if (HEADING_SIZES[tag]) {
    return [
      { text: inlinePdf(el), fontSize: HEADING_SIZES[tag], bold: true, margin: [0, 8, 0, 4] },
    ];
  }
  if (tag === "p") {
    // Mixed text+image paragraphs fall through to the inline path, where the
    // image degrades to its alt text.
    const image = soleImage(el);
    if (image) return imageBlock(image, width);
    const text = inlinePdf(el);
    return text.length ? [{ text, margin: [0, 0, 0, 8] }] : [];
  }
  if (tag === "ul" || tag === "ol") return [{ ...listNode(el, width), margin: [0, 0, 0, 8] }];
  if (tag === "blockquote") {
    // Quotes nested deeper than half the page stop moving in, to leave room for text.
    const indent = width > CONTENT_WIDTH / 2 ? QUOTE_INDENT : 0;
    const stack = quoteChildren(el).flatMap((child) => blocksForNode(child, width - indent));
    if (stack.length === 0) return [];
    return [{ stack, italics: true, color: "#555555", margin: [indent, 0, 0, 0] }];
  }
  if (tag === "pre") {
    // The code block's background and default text color are inlined onto the
    // <pre> by prepareContent (PDF) so the cell matches the active code theme.
    const style = (el as HTMLElement).style;
    const fill = cssColorToHex(style?.backgroundColor) ?? "#f4f4f4";
    const baseColor = cssColorToHex(style?.color);
    return [
      {
        table: {
          widths: ["*"],
          body: [[{ text: codeRuns(el, baseColor), preserveLeadingSpaces: true, fontSize: 9 }]],
        },
        layout: { fillColor: () => fill, hLineWidth: () => 0, vLineWidth: () => 0 },
        margin: [0, 0, 0, 8],
      },
    ];
  }
  if (tag === "hr") {
    return [
      {
        canvas: [
          {
            type: "line",
            x1: 0,
            y1: 3,
            x2: width,
            y2: 3,
            lineWidth: 0.5,
            lineColor: "#cccccc",
          },
        ],
        margin: [0, 4, 0, 8],
      },
    ];
  }
  if (tag === "table") return [tableNode(el)];
  if (tag === "svg") return [svgNode(el, width)];
  if (tag === "img") return imageBlock(el, width);

  // A note embed (`![[note]]`) renders as a bordered block on screen; mirror
  // that in the PDF by boxing its content in a single-cell table so the embed
  // stays visually distinct rather than flattening into the surrounding text.
  if (tag === "div" && el.classList.contains("markdown-embed")) {
    const inner = Array.from(el.childNodes).flatMap((c) => blocksForNode(c, width));
    if (inner.length === 0) return [];
    return [
      {
        table: { widths: ["*"], body: [[{ stack: inner }]] },
        layout: {
          hLineWidth: () => 0.75,
          vLineWidth: () => 0.75,
          hLineColor: () => "#d0d0d0",
          vLineColor: () => "#d0d0d0",
          paddingLeft: () => 10,
          paddingRight: () => 10,
          paddingTop: () => 8,
          paddingBottom: () => 8,
        },
        margin: [0, 4, 0, 8],
      },
    ];
  }

  // Block math the PDF pass could not rasterize: its TeX source, never the
  // rendered glyph spans.
  const mathSource = el.getAttribute("data-math-source");
  if (mathSource !== null) {
    const tex = mathSource.trim();
    return tex ? [{ text: tex, italics: true, margin: [0, 0, 0, 8] }] : [];
  }

  if (CONTAINER_TAGS.has(tag)) {
    const children = el.closest("blockquote, li") ? quoteChildren(el) : Array.from(el.childNodes);
    return children.flatMap((c) => blocksForNode(c, width));
  }

  // Inline-level element at block position (e.g. a bare <a>), which may hold
  // marked math whose rendered glyph spans must not go in as text: wrapped, since
  // inlinePdf reads a node's children and would drop the element's own link or style.
  const wrapper = document.createElement("div");
  wrapper.append(el.cloneNode(true));
  const inline = inlinePdf(wrapper);
  return inline.length ? [{ text: inline, margin: [0, 0, 0, 8] }] : [];
}

/**
 * Walk a prepared HTML fragment into a pdfmake content array. Block-level SVG
 * (light-rendered diagrams, SVG images) embeds as vector `svg` nodes; math
 * the PDF pass could not capture falls back to its LaTeX source.
 *
 * Takes either markup or an element already mounted in the live document; a
 * mounted root is what lets diagrams keep their own CSS (see `svgNode`).
 */
export function convertHtmlToPdf(body: string | Element): Content[] {
  const root =
    typeof body === "string" ? new DOMParser().parseFromString(body, "text/html").body : body;
  const out = Array.from(root.childNodes).flatMap((node) => blocksForNode(node));
  return out.length ? out : [{ text: "" }];
}
