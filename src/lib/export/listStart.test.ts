import { describe, expect, it } from "vitest";
import { docxBody, docxNumbering } from "@/test/docxBody";
import { convertHtmlToPdf } from "./htmlToPdf";
import { BODY_FONT_SIZE, CONTENT_WIDTH } from "./svgPdfNode";

// The number an ordered list starts at, in the two formats that write it themselves.

interface PdfList {
  start?: number;
  ol: { stack: [unknown, PdfList] }[];
}
/** The number pdfmake counts a list from: 1 unless it is told another. */
const pdfStart = (list: PdfList) => list.start ?? 1;
const pdfList = (html: string) => (convertHtmlToPdf(html) as unknown as PdfList[])[0];

const attr = (el: Element, tag: string, name = "w:val") =>
  el.getElementsByTagName(tag)[0].getAttribute(name);

/** The list each numbered paragraph is in, its definition, and the number that list starts at on its level. */
async function docxLists(html: string) {
  const lists = Array.from((await docxNumbering(html)).getElementsByTagName("w:num"));
  return Array.from((await docxBody(html)).getElementsByTagName("w:numPr")).map((numbered) => {
    const id = attr(numbered, "w:numId");
    const list = lists.find((el) => el.getAttribute("w:numId") === id)!;
    const level = Array.from(list.getElementsByTagName("w:lvlOverride")).find(
      (el) => el.getAttribute("w:ilvl") === attr(numbered, "w:ilvl"),
    )!;
    return {
      id,
      definition: attr(list, "w:abstractNumId"),
      start: attr(level, "w:startOverride"),
    };
  });
}

const NESTED = '<ol start="9"><li>nine<ol start="4"><li>four</li></ol></li><li>ten</li></ol>';

describe("an ordered list's start", () => {
  it("is kept in the PDF, on a nested list too", () => {
    const list = pdfList(NESTED);
    expect(pdfStart(list)).toBe(9);
    expect(pdfStart(list.ol[0].stack[1])).toBe(4);
  });

  it("is kept in the DOCX, on a nested list too", async () => {
    const [nine, four, ten] = await docxLists(NESTED);
    expect([nine.start, four.start, ten.start]).toEqual(["9", "4", "9"]);
    expect(ten.id).toBe(nine.id);
    expect(four.id).not.toBe(nine.id);
  });

  it("begins again in the DOCX for each list that has the same one", async () => {
    const html = '<ol start="9"><li>a</li></ol><p>between</p><ol start="9"><li>b</li></ol>';
    const [first, second] = await docxLists(html);
    expect([first.start, second.start]).toEqual(["9", "9"]);
    expect(second.id).not.toBe(first.id);
  });

  it("goes on in the DOCX after a list in a quote that has the same one", async () => {
    const inner = '<blockquote><ol start="9"><li>x</li><li>y</li></ol></blockquote>';
    const lists = await docxLists(`<ol start="9"><li>a${inner}</li><li>b</li></ol>`);
    const [a, x, , b] = lists;
    expect(b.id).toBe(a.id);
    // Word counts on across lists that share a definition.
    expect(x.definition).not.toBe(a.definition);
  });

  it.each([
    [9, 1, 1],
    [9, 2, 2],
    [998, 3, 4],
  ])("leaves room in the PDF for the last number, from %i for %i items", (start, count, digits) => {
    const items = "<li>a</li>".repeat(count - 1);
    const [list] = convertHtmlToPdf(`<ol start="${start}">${items}<li>a<hr></li></ol>`) as [
      { ol: { stack: [unknown, { canvas: [{ x2: number }] }] }[] },
    ];
    const marker = BODY_FONT_SIZE * (0.52 + 0.562 * digits);
    expect(list.ol[count - 1].stack[1].canvas[0].x2).toBeCloseTo(CONTENT_WIDTH - marker);
  });

  it.each([
    ["0", 0],
    ["999999999", 999999999],
    ["", 1],
    ["-3", 1],
    ["2.5", 1],
    ["1e3", 1],
    ["0x10", 1],
    ["9999999999", 1],
    ["Infinity", 1],
    ["nine", 1],
  ])("of %j is read as %i", async (value, start) => {
    const html = `<ol start="${value}"><li>a</li></ol>`;
    expect(pdfStart(pdfList(html))).toBe(start);
    expect(await docxLists(html)).toMatchObject([{ start: String(start) }]);
  });

  it("is 1 when the list names none", async () => {
    const html = "<ol><li>a</li></ol>";
    expect(pdfStart(pdfList(html))).toBe(1);
    expect(await docxLists(html)).toMatchObject([{ start: "1" }]);
  });
});
