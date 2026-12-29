import { describe, expect, it, vi } from "vitest";
import { expectConsole } from "@/test/consoleGuard";
import { docxBody, docxNumbering, docxParagraphs, leftOf } from "@/test/docxBody";
import { convertHtmlToPdf } from "./htmlToPdf";
import { buildPdf } from "./pdf";
import { CONTENT_WIDTH } from "./svgPdfNode";

vi.mock("@/lib/export/pdfFonts", () => import("@/test/robotoVfs"));

// What a list item holds, in the two formats that write it block by block.

type Node = Record<string, unknown>;

/** The items of the first list `html` holds. */
function pdfItems(html: string): { stack: Node[]; listType?: string }[] {
  const [list] = convertHtmlToPdf(html) as unknown as Record<string, never>[];
  return list.ul ?? list.ol;
}

const CODE = "<pre><code>p\nq\n</code></pre>";
const TABLE = "<table><tr><td>1</td><td>2</td></tr></table>";
const TASKS =
  '<ul><li><input type="checkbox" checked disabled> done</li>' +
  '<li><input type="checkbox" disabled> open</li></ul>';
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAAAAADhZOFXAAAADElEQVR4nGNgoA4AAABIAAEuuDx+AAAAAElFTkSuQmCC";
// A tight item and a loose one, as Markdown writes them.
const tight = (inner: string) => `<ul>\n<li>item\n${inner}\n</li>\n<li>next</li>\n</ul>`;
const loose = (inner: string) =>
  `<ul>\n<li>\n<p>item</p>\n${inner}\n</li>\n<li>\n<p>next</p>\n</li>\n</ul>`;
const BLOCKS: [string, string, string][] = [
  ["a code block", CODE, "table"],
  ["a table", TABLE, "table"],
  ["a quote", "<blockquote>\n<p>said</p>\n</blockquote>", "stack"],
  ["a heading", "<h2>title</h2>", "fontSize"],
];
const PICTURE = `<img src="${PNG}" alt="shot">`;
/** `PNG` with the width its header declares changed to `width` pixels. */
function pngOfWidth(width: number): string {
  const bytes = Uint8Array.from(atob(PNG.split(",")[1]), (char) => char.charCodeAt(0));
  new DataView(bytes.buffer).setUint32(16, width);
  return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
}
const nest = (depth: number, inner: string, tag = "ul") =>
  `${`<${tag}><li>a`.repeat(depth)}${inner}${`</li></${tag}>`.repeat(depth)}`;

describe("a list item in the PDF export", () => {
  it.each(BLOCKS)("keeps %s under its text", (_, inner, kind) => {
    for (const html of [tight(inner), loose(inner), `<blockquote>${loose(inner)}</blockquote>`]) {
      const [top] = convertHtmlToPdf(html) as unknown as { stack?: { ul: Node[] }[]; ul: Node[] }[];
      const [item, next] = (top.stack?.[0] ?? top).ul as { stack: Node[]; text: string[] }[];
      expect(item.stack).toHaveLength(2);
      expect((item.stack[0].text as string[]).join("").trim()).toBe("item");
      expect(item.stack[1]).toHaveProperty(kind);
      expect(next.text.join("").trim()).toBe("next");
    }
  });

  it("draws the checkboxes of a task list in an item's quote", () => {
    const [item] = pdfItems(loose(`<blockquote>${TASKS}</blockquote>`));
    const [list] = item.stack[1].stack as { ul: { listType: string }[] }[];
    expect(list.ul.map(({ listType }) => listType)).toEqual(["none", "none"]);
    expect(JSON.stringify(list)).toContain("<svg");
  });

  it("keeps a task's checkbox beside its text, and its block under it", () => {
    const [item] = pdfItems(`<ul><li><input type="checkbox" checked> task${CODE}</li></ul>`);
    expect(item.listType).toBe("none");
    expect(JSON.stringify(item.stack[0])).toMatch(/<svg.*"task"/);
    expect(item.stack[1]).toHaveProperty("table");
  });

  it("keeps blocks, sub-lists and text in their order", () => {
    const [item] = pdfItems(loose(`${CODE}<ol><li>sub</li></ol><p>then</p>`));
    expect(item.stack.map((node) => Object.keys(node)[0])).toEqual(["text", "table", "ol", "text"]);
  });

  it("keeps an item that is only a block", () => {
    const [item] = pdfItems(`<ul><li>${CODE}</li></ul>`);
    expect(item.stack.map((node) => Object.keys(node)[0])).toEqual(["text", "table"]);
  });

  it.each([
    ["a diagram", '<svg width="20" height="10" viewBox="0 0 20 10"></svg>'],
    ["a rule", "<hr>"],
    [
      "a quoted picture",
      `<blockquote><blockquote><p><img src="${PNG}"></p></blockquote></blockquote>`,
    ],
  ])("gives an item that is only %s a line for its marker", (_, inner) => {
    // pdfmake draws a marker on a line of text, and an empty text has none.
    expect(pdfItems(`<ol><li>${inner}</li></ol>`)[0].stack[0].text).toBe("\u00a0");
    expect(pdfItems(`<ol><li>a${inner}</li></ol>`)[0].stack[0].text).toEqual(["a"]);
    const [task] = pdfItems(`<ul><li><input type="checkbox">${inner}</li></ul>`);
    expect(JSON.stringify(task.stack[0])).toContain("<svg");
  });

  it("draws a picture under its step, between the paragraphs around it", () => {
    for (const html of [
      loose(`<p>${PICTURE}</p>\n<p>then</p>`),
      tight(`<p>${PICTURE}</p>then`),
      `<ol><li><p>item</p><p>${PICTURE}</p><p>then</p></li></ol>`,
    ]) {
      const [{ stack }] = pdfItems(html);
      expect(stack.map((node) => Object.keys(node)[0])).toEqual(["text", "image", "text"]);
      expect((stack[0].text as string[]).join("").trim()).toBe("item");
      expect((stack[2].text as string[]).join("").trim()).toBe("then");
    }
  });

  it("sets an item's paragraphs apart as it does any others", () => {
    for (const box of ["", '<input type="checkbox"> ']) {
      const [{ stack }] = pdfItems(`<ul><li><p>${box}a</p><p>b</p><p>c</p></li></ul>`);
      expect(stack.map((node) => (node.margin as number[])[3])).toEqual([8, 8, 8]);
    }
  });

  it("keeps text after a sub-list under it", () => {
    for (const html of [loose("<ul><li>sub</li></ul>\n<p>then</p>"), tight("<ul></ul>then")]) {
      const [{ stack }] = pdfItems(html);
      expect(stack.map((node) => Object.keys(node)[0])).toEqual(["text", "ul", "text"]);
    }
  });

  it("draws a picture that starts an item, under a line for its marker or checkbox", () => {
    for (const inner of [PICTURE, `\n<p>${PICTURE}</p>\n`, `${PICTURE}<ul><li>sub</li></ul>`]) {
      const [{ stack }] = pdfItems(`<ol><li>${inner}</li></ol>`);
      expect(stack[0].text).toBe("\u00a0");
      expect(stack[1]).toHaveProperty("image");
    }
    for (const tag of ["ul", "ol"]) {
      const task = `<p><input type="checkbox"> ${PICTURE}</p>`;
      const [{ stack }] = pdfItems(`<${tag}><li>${task}</li></${tag}>`);
      // The line of text is what a numbered task's number stands on.
      expect(JSON.stringify(stack[0])).toMatch(/<svg.*"\u00a0"/);
      expect(stack[1]).toHaveProperty("image");
    }
  });

  it("keeps the marker of an item whose first picture leaves nothing on its line", () => {
    const [{ stack }] = pdfItems(`<ul><li><p><img src="x.webp"></p><p>${PICTURE}</p></li></ul>`);
    expect(stack[0].text).toBe("\u00a0");
    expect(stack[1]).toHaveProperty("image");
  });

  it("describes a picture it cannot draw on the item's line, beside a task's checkbox", () => {
    const shot = '<img src="x.webp" alt="shot">';
    const described = { text: [{ text: "shot", italics: true }] };
    expect(pdfItems(`<ul><li>${shot}</li></ul>`)).toEqual([described]);
    const [task] = pdfItems(`<ol><li><input type="checkbox">${shot}</li></ol>`) as unknown as [
      { columns: Node[] },
    ];
    expect(task.columns[1]).toMatchObject(described);
  });

  it("writes nothing for a wrapper that holds nothing", () => {
    expect(pdfItems("<ul><li><div></div></li></ul>")[0].stack).toHaveLength(1);
  });

  it("keeps a line in a wrapper whole", () => {
    const [item] = pdfItems(`<ul><li>item<div>some <b>bold</b> text</div></li></ul>`);
    expect(item.stack).toHaveLength(2);
    expect(item.stack[1].text).toHaveLength(3);
  });

  it.each([
    ["ul", 1],
    ["ol", 1],
    ["ol", 12],
  ])(
    "fits a diagram, a picture and a rule in a %s of %i in what its indent leaves",
    (tag, count) => {
      const wide = '<svg width="2000" height="10" viewBox="0 0 2000 10"></svg>';
      const image = `<p><img src="${PNG}" data-capture-width="2000"></p>`;
      const items = "<li>a</li>".repeat(count - 1);
      const item = pdfItems(`<${tag}>${items}<li>a${wide}${image}<hr></li></${tag}>`)[count - 1];
      const [, diagram, picture, rule] = item.stack;
      const [{ x2 }] = rule.canvas as { x2: number }[];
      expect(diagram.width).toBeCloseTo(x2);
      expect(picture.width).toBeCloseTo(x2);
      // The marker takes some of the page, more for a number of two digits.
      expect(CONTENT_WIDTH - x2).toBeGreaterThan(count > 9 ? 17 : 11);
      expect(CONTENT_WIDTH - x2).toBeLessThan(count > 9 ? 19 : 13);
    },
  );

  it("draws blocks in a list nested past the page's width", async () => {
    // pdfmake adds a listener per level.
    expectConsole(/MaxListeners/);
    const svg =
      '<svg width="20" height="10" viewBox="0 0 20 10"><rect width="9" height="9"/></svg>';
    const image = `<p><img src="${PNG}"></p>`;
    const html = nest(60, `${CODE}${TABLE}${svg}${image}<hr><blockquote>q</blockquote>`);
    expect(JSON.stringify(convertHtmlToPdf(html))).not.toMatch(/"(width|x2)":(-|0[,}])/);
    const bytes = await buildPdf(html, { title: "Doc" });
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x25, 0x50, 0x44, 0x46]);
  });

  it("leaves an item of one paragraph and sub-lists as it was", () => {
    const sub = "<ul>\n<li>sub</li>\n</ul>";
    const list = (li: string) => `<ul>\n<li>${li}\n</li>\n<li>c</li>\n</ul>`;
    const expected = (text: string[]) => [
      {
        ul: [{ stack: [{ text }, { ul: [{ text: ["sub"] }] }] }, { text: ["c"] }],
        margin: [0, 0, 0, 8],
      },
    ];
    expect(convertHtmlToPdf(list(`\n<p>a</p>\n${sub}`))).toEqual(expected(["a", "\n", "\n"]));
    expect(convertHtmlToPdf(list(`a\n${sub}`))).toEqual(expected(["a\n", "\n"]));
  });
});

describe("a list item in the DOCX export", () => {
  it("keeps the indent of tasks past Word's nine levels", async () => {
    const task = '<ul><li><input type="checkbox"> a';
    const paragraphs = await docxParagraphs(`${task.repeat(11)}${"</li></ul>".repeat(11)}`);
    expect(paragraphs.slice(-3).map(([, left]) => left)).toEqual(["6480", "7200", "7200"]);
  });

  it.each([
    ["a code block", CODE, "pq", "720"],
    ["a quote", "<blockquote>\n<p>said</p>\n</blockquote>", "said", "1440"],
    ["a heading", "<h2>title</h2>", "title", "720"],
  ])("keeps %s under its text", async (_, inner, text, left) => {
    for (const html of [tight(inner), loose(inner)]) {
      const [item, block, next, after] = await docxParagraphs(`${html}<p>after</p>`);
      expect(item[0]!.trim()).toBe("item");
      expect(block).toEqual([text, left]);
      expect(next[0]!.trim()).toBe("next");
      expect(after).toEqual(["after", null]);
    }
  });

  it("indents a table under its item, and ends it at the page's margin", async () => {
    for (const [html, left] of [
      [loose(TABLE), 720],
      [`<blockquote>${loose(TABLE)}</blockquote>`, 1440],
      [nest(3, TABLE), 2160],
    ] as const) {
      const [table] = (await docxBody(html)).getElementsByTagName("w:tbl");
      expect(table.getElementsByTagName("w:tblInd")[0].getAttribute("w:w")).toBe(String(left));
      // 9026 twips of an A4 page are text; tblW counts in fiftieths of a percent.
      const width = Number(table.getElementsByTagName("w:tblW")[0].getAttribute("w:w")) / 5000;
      expect(width * 9026 + left).toBeGreaterThan(8900);
      expect(width * 9026 + left).toBeLessThanOrEqual(9026);
      expect(table.textContent).toBe("12");
    }
  });

  it("gives each task in an item's quote its checkbox and line", async () => {
    const paragraphs = await docxParagraphs(loose(`<blockquote>${TASKS}</blockquote>`));
    expect(paragraphs.slice(1, 3)).toEqual([
      ["☑ done", "2160"],
      ["☐ open", "2160"],
    ]);
  });

  it("keeps a task's checkbox beside its text, and its block under it", async () => {
    const task = `<ul><li><input type="checkbox" checked> task${CODE}</li></ul>`;
    expect(await docxParagraphs(task)).toEqual([
      ["☑ task", "720"],
      ["pq", "720"],
    ]);
  });

  it("keeps blocks, sub-lists and text in their order", async () => {
    const body = await docxBody(loose(`${CODE}<ol><li>sub</li></ol><p>then</p>`));
    const paragraphs = Array.from(body.getElementsByTagName("w:p"));
    const texts = paragraphs.map((p) => p.textContent!.trim());
    expect(texts).toEqual(["item", "pq", "sub", "then", "next"]);
    const numbered = paragraphs.map((p) => p.getElementsByTagName("w:numPr").length);
    expect(numbered).toEqual([1, 0, 1, 0, 1]);
    expect(paragraphs[2].getElementsByTagName("w:ilvl")[0].getAttribute("w:val")).toBe("1");
  });

  it("writes further paragraphs and pictures as blocks under the item, in order", async () => {
    const body = await docxBody(loose(`<p>${PICTURE}</p>\n<ul>\n<li>sub</li>\n</ul>\n<p>then</p>`));
    const paragraphs = Array.from(body.getElementsByTagName("w:p"));
    const numbered = (p: Element) => p.getElementsByTagName("w:numPr").length;
    expect(paragraphs.map((p) => [p.textContent!.trim(), leftOf(p), numbered(p)])).toEqual([
      ["item", null, 1],
      ["", "720", 0],
      ["sub", null, 1],
      ["then", "720", 0],
      ["next", null, 1],
    ]);
    expect(paragraphs[1].getElementsByTagName("w:drawing")).toHaveLength(1);
  });

  it.each([
    ["on the item's line", (picture: string) => `<ul><li>${picture}</li></ul>`, 720],
    ["under it", (picture: string) => `<ul><li><p>a</p><p>${picture}</p></li></ul>`, 720],
    ["in a nested item", (picture: string) => nest(4, picture), 2880],
    [
      "in a quoted item",
      (picture: string) => `<blockquote><ul><li>${picture}</li></ul></blockquote>`,
      1440,
    ],
  ])("ends a wide picture %s at the page's margin", async (_, html, left) => {
    const body = await docxBody(html(`<img src="${pngOfWidth(2000)}">`));
    // 635 EMU to a twip.
    const width = Number(body.getElementsByTagName("wp:extent")[0].getAttribute("cx")) / 635;
    expect(left + width).toBeLessThanOrEqual(9026);
    expect(left + width).toBeGreaterThan(8950);
  });

  it("starts an item that is only a block on a line for its bullet", async () => {
    const [line, code] = Array.from((await docxBody(`<ul><li>${CODE}</li></ul>`)).children);
    expect(line.getElementsByTagName("w:numPr")).toHaveLength(1);
    expect([line.textContent, code.textContent, leftOf(code)]).toEqual(["", "pq", "720"]);
  });

  it("puts the bullet of an item that is only a block on the side its text starts", async () => {
    const [bullet] = (await docxBody("<ul><li><blockquote>سلام</blockquote></li></ul>")).children;
    expect(bullet.getElementsByTagName("w:bidi")).toHaveLength(1);
  });

  it("puts an item's pictures and marker on the side its text starts", async () => {
    const picture = `<p>${PICTURE}</p>`;
    const sides = async (item: string) =>
      Array.from((await docxBody(`<ul><li>${item}</li></ul>`)).getElementsByTagName("w:p")).map(
        (p) => p.getElementsByTagName("w:bidi").length,
      );
    expect(await sides(`<p>سلام</p>${picture}<p>سلام</p>`)).toEqual([1, 1, 1]);
    expect(await sides(`${picture}<p>سلام</p>`)).toEqual([1, 1]);
    expect(await sides(`سلام${CODE}${PICTURE}`)).toEqual([1, 0, 1]);
    expect(await sides(`<p>item</p>${picture}`)).toEqual([0, 0]);
    // Each item goes by its own text, and the outer one's again after a sub-list.
    const nested = `<ul><li><p>item</p>${picture}</li></ul>`;
    expect(await sides(`<p>سلام</p>${nested}${picture}`)).toEqual([1, 0, 0, 1]);
  });

  it("lines a block up with its item past Word's nine levels, in a quote and out of one", async () => {
    // Out of a quote, a bullet there stays at the ninth level's indent.
    const [code] = (await docxParagraphs(nest(12, CODE))).slice(-1);
    expect(code).toEqual(["pq", "6480"]);
    const quoted = await docxParagraphs(`<blockquote>${nest(12, CODE)}</blockquote>`);
    expect(quoted.map(([, left]) => left).slice(-5)).toEqual(Array(5).fill("7200"));
    expect(quoted[7][1]).toBe("6480");
  });

  it("never moves a quote left of the item it is in", async () => {
    const paragraphs = await docxParagraphs(nest(12, `${CODE}<blockquote>said</blockquote>`));
    expect(paragraphs.slice(-2).map(([text]) => text)).toEqual(["pq", "said"]);
    const [code, quote] = paragraphs.slice(-2).map(([, left]) => Number(left));
    expect(quote).toBeGreaterThanOrEqual(code);
    expect(quote).toBeLessThan(9026 * 0.85);
  });

  it("numbers and indents all nine of Word's list levels, with a block under each", async () => {
    const html = nest(9, CODE, "ol");
    const numbering = await docxNumbering(html);
    const id = (await docxBody(html)).getElementsByTagName("w:numId")[0].getAttribute("w:val");
    const byId = (tag: string, attr: string, value: string | null) =>
      Array.from(numbering.getElementsByTagName(tag)).find(
        (el) => el.getAttribute(attr) === value,
      )!;
    const definition = byId("w:num", "w:numId", id).getElementsByTagName("w:abstractNumId")[0];
    const levels = Array.from(
      byId("w:abstractNum", "w:abstractNumId", definition.getAttribute("w:val")).children,
    ).filter((el) => el.tagName === "w:lvl");
    expect(
      levels.map((level) => [
        level.getElementsByTagName("w:lvlText")[0].getAttribute("w:val"),
        leftOf(level),
      ]),
    ).toEqual(Array.from({ length: 9 }, (_, i) => [`%${i + 1}.`, String(720 * (i + 1))]));
    expect((await docxParagraphs(html)).at(-1)).toEqual(["pq", "6480"]);
  });

  it("leaves an item of one paragraph and sub-lists as it was", async () => {
    const list = "<ul>\n<li>\n<p>a</p>\n<ul>\n<li>sub</li>\n</ul>\n</li>\n<li>c</li>\n</ul>";
    const paragraphs = await docxParagraphs(list);
    expect(paragraphs.map(([text, left]) => [text!.trim(), left])).toEqual([
      ["a", null],
      ["sub", null],
      ["c", null],
    ]);
  });
});
