import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildDocx } from "./docx";
import { convertHtmlToPdf } from "./htmlToPdf";

const row = (cells: string) => `<table><tr>${cells}</tr></table>`;
// As a Markdown column writes it, as raw HTML may, and what aligns nothing.
const CELLS = row(
  '<th style="text-align: center">a</th><td style="text-align: right">b</td>' +
    '<td align="RIGHT">c</td><td style="text-align: left" align="right">d</td>' +
    '<td>e</td><td align="char">f</td>',
);
const EXPECTED = ["center", "right", "right", "left", undefined, undefined];

describe("a table column's alignment", () => {
  it("reaches the PDF's cells", () => {
    const [node] = convertHtmlToPdf(CELLS) as unknown as [
      { table: { body: { alignment?: string }[][] } },
    ];
    expect(node.table.body[0].map((cell) => cell.alignment)).toEqual(EXPECTED);
  });

  async function docxAlignments(html: string) {
    const zip = await JSZip.loadAsync(await buildDocx(html, { title: "Doc" }));
    const xml = await zip.file("word/document.xml")!.async("string");
    const cells = new DOMParser().parseFromString(xml, "text/xml").getElementsByTagName("w:tc");
    return Array.from(
      cells,
      (cell) => cell.getElementsByTagName("w:jc")[0]?.getAttribute("w:val") ?? undefined,
    );
  }

  it("reaches the DOCX's cells", async () => {
    expect(await docxAlignments(CELLS)).toEqual(EXPECTED);
  });

  it("keeps a right-to-left DOCX cell on the side the page shows it", async () => {
    // Word reads the two sides swapped in a right-to-left paragraph.
    const cells = '<td style="text-align: right">سلام</td><td style="text-align: left">سلام</td>';
    expect(await docxAlignments(row(cells))).toEqual(["left", "right"]);
  });
});
