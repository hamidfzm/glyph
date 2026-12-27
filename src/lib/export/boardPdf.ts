// Spatial vector PDF of a board. One custom-sized page reproduces the
// board layout: groups and cards as rounded vector rectangles, edges (with
// arrowheads and labels) as an embedded svg, and each card's markdown
// converted to real selectable text placed at the card's position. CSS pixels
// map 1:1 to PDF points: the page is simply as large as the board.

import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import type { ExportedBoard, ExportedBox } from "@/lib/plugins/types";
import { convertHtmlToPdf } from "./htmlToPdf";
import type { PdfMetadata } from "./pdf";
import { loadPdfEngine } from "./pdfEngine";
import { cssColorToHex } from "./pdfInline";
import { buildWithRepairs } from "./pdfRepairs";

/** A board with the HTML of each box's content, repaired where the engine refused it. */
interface DrawnBoard extends ExportedBoard {
  boxes: (ExportedBox & { html?: string })[];
}

/** Mirrors the on-screen card content padding (the canvas plugin's canvas.css: 10px 14px). */
const CARD_PAD_X = 14;
const CARD_PAD_Y = 10;

function rect(card: ExportedBox): Content {
  return {
    canvas: [
      {
        type: "rect",
        x: 0,
        y: 0,
        w: card.width,
        h: card.height,
        r: card.kind === "group" ? 12 : 10,
        lineWidth: 1,
        lineColor: cssColorToHex(card.borderColor) ?? "#c8c8cd",
        color: cssColorToHex(card.background) ?? (card.kind === "group" ? "#f2f2f4" : "#ffffff"),
      },
    ],
    absolutePosition: { x: card.x, y: card.y },
  };
}

/** A width-constrained block at an absolute page position. */
function placed(x: number, y: number, width: number, stack: Content[]): Content {
  return {
    columns: [{ width, stack }],
    absolutePosition: { x, y },
  };
}

export async function buildBoardPdf(board: ExportedBoard, meta: PdfMetadata): Promise<Uint8Array> {
  const engine = await loadPdfEngine();
  const draw = (html: string) => engine.createPdf({ content: convertHtmlToPdf(html) }).getBuffer();
  return buildWithRepairs(draw, async (repair) => {
    const boxes = await Promise.all(
      board.boxes.map(async (box) => ({
        ...box,
        html: box.content && (await repair(box.content.innerHTML)),
      })),
    );
    return renderBoard(engine, { ...board, boxes }, meta);
  });
}

async function renderBoard(
  engine: Awaited<ReturnType<typeof loadPdfEngine>>,
  board: DrawnBoard,
  meta: PdfMetadata,
): Promise<Uint8Array> {
  const content: Content[] = [];

  // Paint order matches the board: groups behind, then edges, then cards.
  const groups = board.boxes.filter((c) => c.kind === "group");
  const cards = board.boxes.filter((c) => c.kind === "card");

  for (const group of groups) {
    content.push(rect(group));
    if (group.label) {
      content.push(
        placed(group.x + 10, group.y + 7, group.width - 20, [
          { text: group.label, fontSize: 8, color: "#8e8e93", bold: true },
        ]),
      );
    }
  }

  content.push({
    svg: board.edges,
    width: board.width,
    absolutePosition: { x: 0, y: 0 },
  });

  for (const card of cards) {
    content.push(rect(card));
    const innerWidth = card.width - CARD_PAD_X * 2;
    if (card.html) {
      content.push(
        placed(card.x + CARD_PAD_X, card.y + CARD_PAD_Y, innerWidth, convertHtmlToPdf(card.html)),
      );
    }
  }

  const docDefinition: TDocumentDefinitions = {
    info: { title: meta.title, author: meta.author },
    pageSize: { width: board.width, height: board.height },
    pageMargins: [0, 0, 0, 0],
    content,
    // Card text renders at ~87.5% of the document size on the board; PDF
    // points are slightly larger than CSS pixels, so 8.5pt lands close.
    defaultStyle: { fontSize: 8.5, lineHeight: 1.25 },
  };

  const buffer = await engine.createPdf(docDefinition).getBuffer();
  return new Uint8Array(buffer);
}
