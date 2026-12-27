import { describe, expect, it, vi } from "vitest";
import type { ExportedBoard } from "@/lib/plugins/types";
import { embeddedFaces, ROBOTO_FACES } from "@/test/pdfFaces";
import { buildBoardPdf } from "./boardPdf";

vi.mock("@/lib/export/pdfFonts", () => import("@/test/robotoVfs"));

function content(html: string): HTMLElement {
  const el = document.createElement("div");
  el.innerHTML = html;
  return el;
}

const MODEL: ExportedBoard = {
  width: 500,
  height: 400,
  boxes: [
    {
      kind: "group",
      x: 10,
      y: 10,
      width: 480,
      height: 380,
      borderColor: "rgb(200, 200, 205)",
      background: "rgba(245, 245, 247, 0.6)",
      label: "Planning",
    },
    {
      kind: "card",
      x: 48,
      y: 48,
      width: 200,
      height: 100,
      borderColor: "rgb(48, 209, 88)",
      background: "rgb(255, 255, 255)",
      content: content("<h1>Card</h1><p>☑ done</p>"),
    },
    {
      kind: "card",
      x: 48,
      y: 200,
      width: 200,
      height: 60,
      borderColor: "rgb(200, 200, 205)",
      background: "rgb(255, 255, 255)",
      content: content('<a href="https://jsoncanvas.org">https://jsoncanvas.org</a>'),
    },
    {
      kind: "card",
      x: 280,
      y: 200,
      width: 200,
      height: 60,
      borderColor: "rgb(200, 200, 205)",
      background: "rgb(255, 255, 255)",
      content: content("<em>plan.md</em>"),
    },
    // An unlabelled group and an empty card draw only their rectangles, and
    // fully transparent colours fall back to the visible defaults.
    {
      kind: "group",
      x: 300,
      y: 10,
      width: 100,
      height: 80,
      borderColor: "rgba(0, 0, 0, 0)",
      background: "rgba(0, 0, 0, 0)",
    },
    {
      kind: "card",
      x: 350,
      y: 300,
      width: 100,
      height: 50,
      borderColor: "rgba(0, 0, 0, 0)",
      background: "rgba(0, 0, 0, 0)",
    },
  ],
  edges:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 400" width="500" height="400">' +
    '<path d="M100 100 C 150 100, 150 200, 200 200" fill="none" stroke="#8e8e93" stroke-width="2"/>' +
    '<polygon points="200,200 192,196 192,204" fill="#8e8e93"/>' +
    '<text x="150" y="150" text-anchor="middle" dominant-baseline="central" font-size="12" fill="#636366">spec</text>' +
    "</svg>",
};

describe("buildBoardPdf", () => {
  it.each(["mailto:a@b.dev", "tel:+123"])("keeps a card's %s link", async (href) => {
    const card = { ...MODEL.boxes[1], content: content(`<a href="${href}">${href}</a>`) };
    const bytes = await buildBoardPdf({ ...MODEL, boxes: [card] }, { title: "b", author: "me" });
    expect(new TextDecoder("latin1").decode(bytes)).toContain(`/URI (${href})`);
  });

  it("produces a valid PDF with the board-sized page", async () => {
    const bytes = await buildBoardPdf(MODEL, { title: "board", author: "me" });
    expect(bytes.length).toBeGreaterThan(1000);
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
    // The custom page size survives into the produced document.
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text).toContain("/MediaBox [0 0 500 400]");
    expect(text.includes("/URI (https://jsoncanvas.org/)")).toBe(true);
  });

  it("draws card text in the four Roboto faces", async () => {
    const bytes = await buildBoardPdf(
      {
        width: 320,
        height: 100,
        boxes: [
          {
            kind: "card",
            x: 10,
            y: 10,
            width: 300,
            height: 80,
            borderColor: "rgb(200, 200, 205)",
            background: "rgb(255, 255, 255)",
            content: content(
              "<p>plain <strong>bold</strong> <em>italic</em> <strong><em>both</em></strong></p>",
            ),
          },
        ],
        edges: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 100"></svg>',
      },
      { title: "board" },
    );
    expect(embeddedFaces(bytes)).toEqual(ROBOTO_FACES);
  });

  it("renders an empty board (no cards, bare svg) without throwing", async () => {
    const bytes = await buildBoardPdf(
      {
        width: 100,
        height: 100,
        boxes: [],
        edges: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>',
      },
      { title: "empty" },
    );
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
  });
});
