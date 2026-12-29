import JSZip from "jszip";
import type { Content } from "pdfmake/interfaces";
import { describe, expect, it } from "vitest";
import { buildDocx } from "./docx";
import { convertHtmlToPdf } from "./htmlToPdf";
import { CONTENT_WIDTH } from "./svgPdfNode";

// What a quote holds, in the two formats that write it block by block.

interface PdfQuote {
  stack: Record<string, unknown>[];
  italics: boolean;
  color: string;
  margin: number[];
}

const pdfQuotes = (html: string) => convertHtmlToPdf(html) as unknown as PdfQuote[];
const pdfQuote = (html: string) => pdfQuotes(html)[0];

async function docxBody(html: string): Promise<Element> {
  const zip = await JSZip.loadAsync(await buildDocx(html, { title: "Doc" }));
  const xml = await zip.file("word/document.xml")!.async("string");
  return new DOMParser().parseFromString(xml, "text/xml").getElementsByTagName("w:body")[0];
}

const leftOf = (el: Element) => el.getElementsByTagName("w:ind")[0]?.getAttribute("w:left") ?? null;

/** Each of the document's own paragraphs: its text and its indent in twips. */
async function docxParagraphs(html: string) {
  return Array.from((await docxBody(html)).children)
    .filter((el) => el.tagName === "w:p")
    .map((el) => [el.textContent, leftOf(el)]);
}

const INTRO = "<p>intro</p>\n";
const quoted = (inner: string) => `<blockquote>\n${INTRO}${inner}\n</blockquote>`;
const TASKS =
  '<ul><li><input type="checkbox" checked disabled> done</li>' +
  '<li><input type="checkbox" disabled> open</li></ul>';
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAAAAADhZOFXAAAADElEQVR4nGNgoA4AAABIAAEuuDx+AAAAAElFTkSuQmCC";

describe("a quote in the PDF export", () => {
  it.each([
    ["a bulleted list", "<ul><li>item</li></ul>", "ul"],
    ["a numbered list", "<ol><li>item</li></ol>", "ol"],
    ["a code block", "<pre>item</pre>", "table"],
    ["a table", "<table><tr><td>item</td></tr></table>", "table"],
    ["a heading", "<h2>item</h2>", "text"],
    ["a nested quote", "<blockquote><p>item</p></blockquote>", "stack"],
  ])("keeps %s beside its paragraph", (_, inner, kind) => {
    expect(JSON.stringify(convertHtmlToPdf(quoted(inner)))).toContain("item");
    const { stack, ...look } = pdfQuote(quoted(inner));
    expect(look).toEqual({ italics: true, color: "#555555", margin: [16, 0, 0, 0] });
    expect(stack).toHaveLength(2);
    expect(stack[0].text).toEqual(["intro"]);
    expect(stack[1]).toHaveProperty(kind);
  });

  it("draws the checkboxes of a quote that holds only a task list", () => {
    const { stack } = pdfQuote(`<blockquote>\n${TASKS}\n</blockquote>`);
    const [list] = stack as unknown as [{ ul: { listType: string; columns: unknown[] }[] }];
    expect(stack).toHaveLength(1);
    expect(list.ul.map((item) => item.listType)).toEqual(["none", "none"]);
    expect(JSON.stringify(list.ul[0])).toContain("<svg");
    expect(JSON.stringify(list)).not.toMatch(/\[[x ]\]/);
  });

  it("draws the checkbox of a numbered task beside its paragraph", () => {
    const { stack } = pdfQuote(quoted('<ol><li><input type="checkbox"> task</li></ol>'));
    expect(JSON.stringify(stack[1].ol)).toMatch(/<svg.*"task"/);
  });

  it("fits a picture and a rule in what the indent leaves of the page", () => {
    const wide = '<svg width="2000" height="10" viewBox="0 0 2000 10"></svg>';
    const image = `<p><img src="${PNG}" data-capture-width="2000"></p>`;
    const { stack } = pdfQuote(quoted(`${wide}${image}<hr>`));
    expect(stack[1].width).toBe(CONTENT_WIDTH - 16);
    expect(stack[2].width).toBe(CONTENT_WIDTH - 16);
    expect(stack[3].canvas).toEqual([expect.objectContaining({ x2: CONTENT_WIDTH - 16 })]);
  });

  it("stops indenting quotes nested too deep to leave room for text", () => {
    let depth = 0;
    let [node] = pdfQuotes(`${"<blockquote>".repeat(100)}deep${"</blockquote>".repeat(100)}`);
    let indent = 0;
    for (; node.stack; node = node.stack[0] as unknown as PdfQuote) {
      indent += node.margin[0];
      depth++;
    }
    expect(depth).toBe(100);
    expect(indent).toBeGreaterThan(CONTENT_WIDTH / 4);
    expect(indent).toBeLessThan(CONTENT_WIDTH * 0.6);
  });

  it("keeps text and inline markup on one line, apart from the blocks around them", () => {
    const { stack } = pdfQuote(
      "<blockquote>some <b>bold</b> text<!-- c --><hr> <i>more</i></blockquote>",
    );
    expect(stack).toHaveLength(3);
    expect(stack[0].text).toEqual(["some ", expect.objectContaining({ bold: true }), " text"]);
    expect(stack[2].text).toEqual([expect.objectContaining({ text: "more" })]);
  });

  it("keeps a line in a quoted wrapper whole, apart from the summary above it", () => {
    const { stack } = pdfQuote(
      "<blockquote><details><summary>more</summary>some <b>bold</b> text</details></blockquote>",
    );
    expect(stack.map(({ text }) => (text as unknown[]).length)).toEqual([1, 3]);
  });

  it("draws a figure's picture, and leaves one inside a line as its description", () => {
    const image = `<img src="${PNG}" alt="badge">`;
    const figure = `<figure>${image}<figcaption>caption</figcaption></figure>`;
    const { stack } = pdfQuote(`<blockquote>${figure}see ${image} here</blockquote>`);
    expect(stack).toHaveLength(3);
    expect(stack[0].image).toBe(PNG);
    expect(stack[1].text).toEqual(["caption"]);
    expect(stack[2].text).toEqual(["see ", expect.objectContaining({ text: "badge" }), " here"]);
  });

  it("writes nothing for an empty quote", () => {
    expect(convertHtmlToPdf("<p>a</p><blockquote> <!-- c --></blockquote>")).toHaveLength(1);
  });
});

describe("a quote in the DOCX export", () => {
  it.each([
    ["a bulleted list", "<ul><li>item</li></ul>", "1440"],
    ["a numbered list", "<ol><li>item</li></ol>", "1440"],
    ["a code block", "<pre>item</pre>", "720"],
    ["a heading", "<h2>item</h2>", "720"],
    ["loose text", "item", "720"],
    ["block math", '<div data-math-source="item"></div>', "720"],
    ["an element it has no rule for", "<dl><dt>item</dt></dl>", "720"],
    ["a nested quote", "<blockquote><p>item</p></blockquote>", "1440"],
  ])("keeps %s beside its paragraph", async (_, inner, left) => {
    const [intro, item, after] = await docxParagraphs(`${quoted(inner)}<p>after</p>`);
    expect(intro).toEqual(["intro", "720"]);
    expect(item[0]!.trim()).toBe("item");
    expect(item[1]).toBe(left);
    // The indent ends with the quote.
    expect(after).toEqual(["after", null]);
  });

  it("gives a quote that holds only a task list a checkbox and a line per task", async () => {
    expect(await docxParagraphs(`<blockquote>\n${TASKS}\n</blockquote>`)).toEqual([
      ["☑ done", "1440"],
      ["☐ open", "1440"],
    ]);
  });

  it("keeps a numbered task's number and checkbox beside its paragraph", async () => {
    const body = await docxBody(quoted('<ol><li><input type="checkbox"> task</li></ol>'));
    const task = body.children[1];
    expect([task.textContent, leftOf(task)]).toEqual(["☐ task", "1440"]);
    expect(task.getElementsByTagName("w:numPr")).toHaveLength(1);
  });

  it("writes nothing for an empty quote", async () => {
    expect(await docxParagraphs("<p>a</p><blockquote> </blockquote>")).toEqual([["a", null]]);
  });

  it("indents a sub-list past its quoted list, and keeps their numbers and bullets", async () => {
    const body = await docxBody(quoted("<ol><li>one<ul><li>sub</li></ul></li></ol>"));
    const [, one, sub] = Array.from(body.children);
    expect([leftOf(one), leftOf(sub)]).toEqual(["1440", "2160"]);
    for (const item of [one, sub]) expect(item.getElementsByTagName("w:numPr")).toHaveLength(1);
  });

  it("indents a table and a note embed, and ends both at the page's margin", async () => {
    const embed = '<div class="markdown-embed"><p>boxed</p></div>';
    for (const inner of ["<table><tr><td>boxed</td></tr></table>", embed]) {
      const body = await docxBody(quoted(inner));
      const [table] = body.getElementsByTagName("w:tbl");
      expect(table.getElementsByTagName("w:tblInd")[0].getAttribute("w:w")).toBe("720");
      // 9026 twips of an A4 page are text; tblW counts in fiftieths of a percent.
      const width = Number(table.getElementsByTagName("w:tblW")[0].getAttribute("w:w")) / 5000;
      expect(width * 9026 + 720).toBeGreaterThan(8900);
      expect(width * 9026 + 720).toBeLessThanOrEqual(9026);
      // Inside the box the text starts at the box's own edge.
      const [paragraph] = table.getElementsByTagName("w:p");
      expect([paragraph.textContent, leftOf(paragraph)]).toEqual(["boxed", null]);
    }
  });

  it("keeps a quoted table apart from a table right before or after it", async () => {
    // With nothing between them, a reader joins the two at the first one's indent.
    const table = "<table><tr><td>cell</td></tr></table>";
    const quote = `<blockquote>${table}</blockquote>`;
    const embed = `<div class="markdown-embed">${quote}${table}</div>`;
    for (const html of [`${quote}${table}`, `${table}${quote}`, `${quote}<div>${embed}</div>`]) {
      const body = await docxBody(html);
      for (const joined of Array.from(body.getElementsByTagName("w:tbl"))) {
        expect(joined.nextElementSibling?.tagName).not.toBe("w:tbl");
      }
    }
  });

  it("stops indenting quotes nested too deep to leave room for text", async () => {
    const nest = (inner: string) =>
      `${"<blockquote>".repeat(100)}${inner}${"</blockquote>".repeat(100)}`;
    const [[text, left]] = await docxParagraphs(nest("deep"));
    expect(text).toBe("deep");
    expect(Number(left)).toBeGreaterThan(2000);
    expect(Number(left)).toBeLessThan(9026 * 0.6);
    const [width] = (
      await docxBody(nest("<table><tr><td>a</td></tr></table>"))
    ).getElementsByTagName("w:tblW");
    expect(Number(width.getAttribute("w:w"))).toBeGreaterThan(2000);
  });

  it("fits a wide picture in what the indent leaves of the page", async () => {
    // The same picture, its header claiming 2000 pixels across.
    const bytes = atob(PNG.split(",")[1]);
    const wide = btoa(`${bytes.slice(0, 16)}\x00\x00\x07\xd0${bytes.slice(20)}`);
    const image = `<p><img src="data:image/png;base64,${wide}"></p>`;
    const body = await docxBody(
      `<blockquote>${image}<blockquote>${image}</blockquote></blockquote>`,
    );
    for (const paragraph of Array.from(body.getElementsByTagName("w:p"))) {
      const [extent] = paragraph.getElementsByTagName("wp:extent");
      // 635 EMU to a twip.
      const right = Number(leftOf(paragraph)) + Number(extent.getAttribute("cx")) / 635;
      expect(right).toBeGreaterThan(8900);
      expect(right).toBeLessThanOrEqual(9026);
    }
  });

  it("keeps a line whole in a note embed inside a quote", async () => {
    const body = await docxBody(
      '<blockquote><div class="markdown-embed"><div>some <b>bold</b> text</div></div></blockquote>',
    );
    const paragraphs = Array.from(body.getElementsByTagName("w:p"), (el) => el.textContent);
    expect(paragraphs[0]).toBe("some bold text");
  });

  it("writes a list nested past Word's nine levels, with room for its text", async () => {
    const list = `${"<ul><li>a".repeat(12)}${"</li></ul>".repeat(12)}`;
    const deep = `${"<blockquote>".repeat(8)}${list}${"</blockquote>".repeat(8)}`;
    for (const html of [list, deep]) {
      const paragraphs = await docxParagraphs(html);
      expect(paragraphs).toHaveLength(12);
      for (const [, left] of paragraphs) expect(Number(left)).toBeLessThan(9026 * 0.85);
    }
  });

  it("keeps a line in a quoted wrapper whole, apart from the summary above it", async () => {
    const paragraphs = await docxParagraphs(
      "<blockquote><details><summary>more</summary>some <b>bold</b> text</details></blockquote>",
    );
    expect(paragraphs).toEqual([
      ["more", "720"],
      ["some bold text", "720"],
    ]);
  });

  it("keeps text and inline markup in one paragraph, apart from the blocks around them", async () => {
    const paragraphs = await docxParagraphs(
      "<blockquote>some <b>bold</b> text<h2>title</h2> <i>more</i></blockquote>",
    );
    expect(paragraphs.map(([text]) => text)).toEqual(["some bold text", "title", "more"]);
  });
});

it("leaves content outside a quote where it was", async () => {
  const [list] = convertHtmlToPdf("<ul><li>item</li></ul>") as unknown as Record<string, Content>[];
  expect(list).toEqual({ ul: [{ text: ["item"] }], margin: [0, 0, 0, 8] });
  expect(await docxParagraphs("<ul><li>item</li></ul><p>a</p>")).toEqual([
    ["item", null],
    ["a", null],
  ]);
});
