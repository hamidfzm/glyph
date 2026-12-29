import {
  AlignmentType,
  HeadingLevel,
  type IParagraphOptions,
  type ITableOptions,
  LevelFormat,
  type NumberingDefinition,
  Paragraph,
  type ParagraphChild,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { isRtlText } from "@/lib/textDirection";
import { cellAlignment } from "./cellAlignment";
import { takeTaskBox } from "./checkboxes";
import { CONTAINER_TAGS } from "./containerTags";
import { inlineRuns, textRun } from "./docxInline";
import { listItemParts } from "./listItemParts";
import { listStart } from "./listStart";
import { quoteChildren } from "./quoteChildren";

const MONOSPACE = "Courier New";
const INDENT_STEP = 720; // twips (0.5in) per nesting/quote level
// Quotes and lists nested deeper stop moving in, to leave room for text.
const MAX_QUOTE_INDENT = INDENT_STEP * 6;
const WORD_LIST_LEVELS = 9;
const MAX_LIST_INDENT = INDENT_STEP * 10;
const TEXT_WIDTH = 9026; // twips between the margins of docx's default A4 page

type Block = Paragraph | Table;

interface Ctx {
  // How many ordered lists have come before.
  orderedLists: number;
  // How far the quotes and list items around a block move it in, in twips.
  indent: number;
  // The list item around a block, for the side of the page a picture goes on.
  item?: Element;
}

const HEADING_BY_TAG: Record<string, IParagraphOptions["heading"]> = {
  h1: HeadingLevel.HEADING_1,
  h2: HeadingLevel.HEADING_2,
  h3: HeadingLevel.HEADING_3,
  h4: HeadingLevel.HEADING_4,
  h5: HeadingLevel.HEADING_5,
  h6: HeadingLevel.HEADING_6,
};

function childElements(el: Element, tag: string): Element[] {
  return Array.from(el.children).filter((c) => c.tagName.toLowerCase() === tag);
}

// Word renders an RTL paragraph (direction + right alignment) when w:bidi is
// set; each block decides from its own first strong character, mirroring the
// viewer's per-block `unicode-bidi: plaintext`. Code blocks stay LTR.
// `undefined` (not `false`) keeps LTR paragraphs free of an explicit
// `w:bidi val="false"` element.
function isRtl(el: Element): true | undefined {
  return isRtlText(el.textContent) || undefined;
}

function indentOf(ctx: Ctx): IParagraphOptions["indent"] {
  return ctx.indent ? { left: ctx.indent } : undefined;
}

// What a picture has of the page, in pixels: 15 twips each. Undefined for all of it.
function imageWidthAt(indent: number): number | undefined {
  return indent ? Math.floor((TEXT_WIDTH - indent) / 15) : undefined;
}

// A table's percentage is of the whole text width, whatever its indent.
function tableBox(ctx: Ctx): Pick<ITableOptions, "width" | "indent"> {
  const size = Math.floor(100 * (1 - ctx.indent / TEXT_WIDTH));
  return {
    width: { size, type: WidthType.PERCENTAGE },
    indent: ctx.indent ? { size: ctx.indent, type: WidthType.DXA } : undefined,
  };
}

// Two tables with nothing between them read as one, at the first one's indent.
function keepTablesApart(blocks: Block[]): Block[] {
  return blocks.flatMap((block, i) =>
    block instanceof Table && blocks[i - 1] instanceof Table ? [new Paragraph({}), block] : [block],
  );
}

function blocksAt(indent: number, nodes: Node[], ctx: Ctx): Block[] {
  const outer = ctx.indent;
  ctx.indent = indent;
  const blocks = nodes.flatMap((node) => blocksForNode(node, ctx));
  ctx.indent = outer;
  return blocks;
}

function codeBlock(el: Element, ctx: Ctx): Paragraph {
  // textContent is never null for an element; the assertion avoids a dead branch.
  const lines = el.textContent!.replace(/\n$/, "").split("\n");
  const children: ParagraphChild[] = [];
  lines.forEach((line, i) => {
    if (i > 0) children.push(new TextRun({ break: 1 }));
    children.push(new TextRun({ text: line, font: MONOSPACE }));
  });
  return new Paragraph({ children, indent: indentOf(ctx), shading: { fill: "F2F2F2" } });
}

function quoteBlocks(el: Element, ctx: Ctx): Block[] {
  // A list may already be further in.
  const indent = Math.max(ctx.indent, Math.min(ctx.indent + INDENT_STEP, MAX_QUOTE_INDENT));
  return blocksAt(indent, quoteChildren(el), ctx);
}

function tableBlock(el: Element, ctx: Ctx): Table {
  const rows: TableRow[] = [];
  for (const tr of Array.from(el.querySelectorAll("tr"))) {
    const cells = Array.from(tr.children).filter((c) => /^(td|th)$/i.test(c.tagName));
    if (cells.length === 0) continue;
    rows.push(
      new TableRow({
        children: cells.map((cell) => {
          const header = cell.tagName.toLowerCase() === "th";
          return new TableCell({
            children: [
              new Paragraph({
                alignment: cellAlignment(cell),
                bidirectional: isRtl(cell),
                children: inlineRuns(cell, { bold: header }),
              }),
            ],
          });
        }),
      }),
    );
  }
  return new Table({ rows, ...tableBox(ctx) });
}

// A note embed (`![[note]]`) is a bordered block on screen; render it as a
// single-cell table so the embedded content stays boxed rather than flattening
// into the surrounding document.
function embedBlock(el: Element, ctx: Ctx): Table {
  // The table is what a quote moves in, not what the table holds.
  const inner = keepTablesApart(blocksAt(0, Array.from(el.childNodes), ctx));
  return new Table({
    ...tableBox(ctx),
    rows: [
      new TableRow({
        children: [new TableCell({ children: inner.length ? inner : [new Paragraph({})] })],
      }),
    ],
  });
}

// Decimal numbering from the list's start, indented per nesting level. Each list
// has a definition of its own: Word goes on counting across lists that share one.
// Bulleted lists use docx's built-in bullets and need none.
function orderedNumbering(listEl: Element, ctx: Ctx): NumberingDefinition {
  const start = listStart(listEl);
  return {
    reference: `glyph-ordered-${ctx.orderedLists++}`,
    levels: Array.from({ length: WORD_LIST_LEVELS }, (_, level) => ({
      level,
      start,
      format: LevelFormat.DECIMAL,
      text: `%${level + 1}.`,
      alignment: AlignmentType.START,
      style: {
        paragraph: { indent: { left: INDENT_STEP * (level + 1), hanging: INDENT_STEP / 2 } },
      },
    })),
  };
}

function listBlocks(listEl: Element, ordered: boolean, level: number, ctx: Ctx): Block[] {
  const out: Block[] = [];
  const reference = ordered ? orderedNumbering(listEl, ctx) : null;
  const wordLevel = Math.min(level, WORD_LIST_LEVELS - 1);
  for (const li of childElements(listEl, "li")) {
    const { line, blocks } = listItemParts(li);
    const isChecked = takeTaskBox(line);
    const indent = {
      left: Math.min(ctx.indent + INDENT_STEP * (level + 1), MAX_LIST_INDENT),
      hanging: INDENT_STEP / 2,
    };
    // A bullet or a number brings this indent itself, but not what is around the list.
    const nested = ctx.indent ? indent : undefined;
    let listProps: IParagraphOptions = { bullet: { level: wordLevel }, indent: nested };
    if (reference) listProps = { numbering: { reference, level: wordLevel }, indent: nested };
    // The box takes the bullet's place, at the indent of one.
    else if (isChecked !== null) listProps = { indent };
    const left = listProps.indent ? indent.left : INDENT_STEP * (wordLevel + 1);
    const children = inlineRuns(line, { maxImageWidth: imageWidthAt(left) });
    // Characters, not docx's CheckBox: only Word shows the symbol that writes.
    if (isChecked !== null) children.unshift(new TextRun(isChecked ? "☑ " : "☐ "));
    out.push(
      new Paragraph({
        ...listProps,
        bidirectional: isRtl(line.textContent!.trim() ? line : li),
        children,
      }),
    );
    const outer = ctx.item;
    ctx.item = li;
    for (const block of blocks) {
      if (block.matches("ul, ol"))
        out.push(...listBlocks(block, block.matches("ol"), level + 1, ctx));
      else out.push(...blocksAt(left, [block], ctx));
    }
    ctx.item = outer;
  }
  return out;
}

function blocksForNode(node: Node, ctx: Ctx): Block[] {
  if (node.nodeType === 3) {
    const text = (node as Text).data.trim();
    return text
      ? [
          new Paragraph({
            indent: indentOf(ctx),
            bidirectional: isRtlText(text) || undefined,
            children: [new TextRun(text)],
          }),
        ]
      : [];
  }
  if (node.nodeType !== 1) return [];
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const indent = indentOf(ctx);

  if (HEADING_BY_TAG[tag]) {
    return [
      new Paragraph({
        heading: HEADING_BY_TAG[tag],
        indent,
        bidirectional: isRtl(el),
        children: inlineRuns(el),
      }),
    ];
  }
  if (tag === "p") {
    const children = inlineRuns(el, { maxImageWidth: imageWidthAt(ctx.indent) });
    // A picture has no text to go by, so it stays on the side of the item it is in.
    const speaker = el.textContent!.trim() ? el : (ctx.item ?? el);
    const bidirectional = isRtl(speaker);
    return children.length ? [new Paragraph({ indent, bidirectional, children })] : [];
  }
  if (tag === "ul" || tag === "ol") return listBlocks(el, tag === "ol", 0, ctx);
  if (tag === "blockquote") return quoteBlocks(el, ctx);
  if (tag === "pre") return [codeBlock(el, ctx)];
  if (tag === "hr") return [new Paragraph({ indent, thematicBreak: true })];
  if (tag === "table") return [tableBlock(el, ctx)];
  if (tag === "svg") return [];
  if (tag === "div" && el.classList.contains("markdown-embed")) return [embedBlock(el, ctx)];

  // Block math: its TeX source as one monospace paragraph, never the rendered
  // markup it would flatten to.
  const mathSource = el.getAttribute("data-math-source");
  if (mathSource !== null) {
    const tex = mathSource.trim();
    return tex ? [new Paragraph({ indent, children: [textRun(tex, { code: true })] })] : [];
  }

  if (CONTAINER_TAGS.has(tag)) {
    const children = el.closest("blockquote, li") ? quoteChildren(el) : Array.from(el.childNodes);
    return children.flatMap((c) => blocksForNode(c, ctx));
  }

  // Unknown element: render its inline content as a paragraph.
  const children = inlineRuns(el);
  return children.length ? [new Paragraph({ indent, bidirectional: isRtl(el), children })] : [];
}

/**
 * Walk a prepared HTML fragment into docx blocks (paragraphs and tables),
 * preserving headings, lists, quotes, code, tables, links, and inline
 * formatting. Always returns at least one block so the document is non-empty.
 */
export function convertHtmlToDocx(bodyHtml: string): Block[] {
  const doc = new DOMParser().parseFromString(bodyHtml, "text/html");
  const ctx: Ctx = { orderedLists: 0, indent: 0 };
  const out = Array.from(doc.body.childNodes).flatMap((node) => blocksForNode(node, ctx));
  return out.length ? keepTablesApart(out) : [new Paragraph({})];
}
