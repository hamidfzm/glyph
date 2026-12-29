import { inflateSync } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { embeddedFaces, ROBOTO_FACES } from "@/test/pdfFaces";
import { buildPdf } from "./pdf";

vi.mock("@/lib/export/pdfFonts", () => import("@/test/robotoVfs"));

describe("buildPdf", () => {
  it("produces a PDF byte stream with the %PDF signature", async () => {
    const bytes = await buildPdf("<h1>Title</h1><p>Body with <strong>bold</strong>.</p>", {
      title: "Doc",
      author: "Ada",
    });
    expect(bytes.length).toBeGreaterThan(100);
    // "%PDF"
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x25, 0x50, 0x44, 0x46]);
  });

  it("draws regular, bold, italic and bold-italic text in the four Roboto faces", async () => {
    const bytes = await buildPdf(
      "<p>plain <strong>bold</strong> <em>italic</em> <strong><em>both</em></strong></p>",
      { title: "Doc" },
    );
    expect(embeddedFaces(bytes)).toEqual(ROBOTO_FACES);
  });

  it("handles lists, tables, code, quotes, and links without throwing", async () => {
    const html =
      "<ol><li>one</li><li>two<ul><li>nested</li></ul></li></ol>" +
      "<table><tr><th>H</th></tr><tr><td>c</td></tr></table>" +
      "<blockquote><p>quote</p></blockquote>" +
      "<pre>const a = 1;\nconst b = 2;</pre>" +
      "<hr>" +
      '<p><a href="https://example.com">link</a></p>';
    const bytes = await buildPdf(html, { title: "Doc" });
    expect(bytes.length).toBeGreaterThan(100);
  });

  it.each([
    ["merged columns", '<tr><td colspan="2">a</td></tr><tr><td>b</td><td>c</td></tr>'],
    ["merged rows", '<tr><td rowspan="2">a</td><td>b</td></tr><tr><td>c</td></tr>'],
    ["a short first row", "<tr><td>a</td></tr><tr><td>b</td><td>c</td></tr>"],
    ["no cells", "<tr></tr>"],
    ["no rows", ""],
  ])("draws a table with %s, in a quote and out of one", async (_, rows) => {
    const table = `<table>${rows}</table>`;
    const bytes = await buildPdf(`${table}<blockquote>${table}</blockquote>`, { title: "Doc" });
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x25, 0x50, 0x44, 0x46]);
  });

  it("renders a diagram styled by its own <style> block and leaves no host behind", async () => {
    // Mermaid and D2 put every fill and stroke in a <style> block with
    // descendant selectors. The content is mounted off-screen for the render so
    // the browser resolves them; the host must be gone once the bytes are back.
    const before = document.body.childElementCount;
    const html =
      '<svg width="120" height="60" viewBox="0 0 120 60">' +
      "<style>.node rect { fill: #ffdfb5; stroke: #0d32b2; }</style>" +
      '<g class="node"><rect x="4" y="4" width="112" height="52"/></g>' +
      "</svg>";
    const bytes = await buildPdf(html, { title: "Doc" });
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x25, 0x50, 0x44, 0x46]);
    expect(document.body.childElementCount).toBe(before);
  });

  it("embeds a vector SVG diagram through the real engine", async () => {
    // Exercises pdfmake's actual svg-to-pdfkit path with a diagram-shaped SVG.
    const html =
      "<h1>Diagram</h1>" +
      '<svg width="120" height="60" viewBox="0 0 120 60">' +
      '<rect x="4" y="4" width="112" height="52" fill="#ffdfb5" stroke="#0d32b2"/>' +
      '<text x="60" y="35" text-anchor="middle" fill="#0d32b2">node</text>' +
      "</svg>";
    const bytes = await buildPdf(html, { title: "Doc" });
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x25, 0x50, 0x44, 0x46]);
  });
});

/** Where each code block's background ends, in points from the page's left edge. */
function codeBlockEnds(bytes: Uint8Array): number[] {
  const pdf = Buffer.from(bytes).toString("latin1");
  const streams = Array.from(pdf.matchAll(/FlateDecode\n>>\nstream\n([\s\S]*?)\nendstream/g), (m) =>
    inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"),
  );
  const rects = streams.flatMap((s) => [...s.matchAll(/^([\d.]+) [\d.]+ ([\d.]+) [\d.]+ re$/gm)]);
  return rects.map(([, x, width]) => Number(x) + Number(width));
}

// Covers patches/pdfmake@0.3.16.patch, a backport of bpampuch/pdfmake#2996: a page break
// inside a list or a quote widened what followed by the indent. A release with it ends the patch.
describe("a page break in the PDF export", () => {
  const code = "<pre><code>code</code></pre>";
  const longCode = `<pre><code>${"line\n".repeat(90)}</code></pre>`;
  const task = '<li><input type="checkbox"> task</li>';
  const nested = (inner: string) => `${"<ul><li>a".repeat(6)}${inner}${"</li></ul>".repeat(6)}`;

  it.each([
    ["a task", `<ul>${task.repeat(50)}</ul>`],
    ["a numbered task", `<ol>${task.repeat(50)}</ol>`],
    ["a nested task", nested(`<ul>${task.repeat(50)}</ul>`)],
    ["a code block in a list", `<ul><li>item${longCode}</li></ul>`],
    ["a code block in a quote", `<blockquote>${longCode}</blockquote>`],
    ["a code block in nested lists", nested(longCode)],
  ])("on %s leaves the code after it inside the right margin", async (_, html) => {
    const ends = codeBlockEnds(await buildPdf(`${code}${html}${code}`, { title: "Doc" }));
    expect(ends.length).toBeGreaterThan(1);
    // An A4 page less its margin of 40.
    for (const end of ends) expect(end).toBeCloseTo(555.28, 1);
  });
});

describe("buildPdf raster fallback", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("retries with the SVG the engine refuses rasterized", async () => {
    const createPdf = vi.fn((definition: object) => ({
      getBuffer: async () => {
        if (JSON.stringify(definition).includes('"svg":')) throw new Error("unsupported svg");
        return new ArrayBuffer(8);
      },
    }));
    vi.doMock("./pdfEngine", () => ({ loadPdfEngine: async () => ({ createPdf }) }));
    const rasterizeSvgsInHtml = vi.fn(async () => "<p>rasterized</p>");
    vi.doMock("./rasterize", () => ({ rasterizeSvgsInHtml }));

    const { buildPdf: build } = await import("./pdf");
    const bytes = await build("<svg><rect></rect></svg>", { title: "Doc" });

    expect(rasterizeSvgsInHtml).toHaveBeenCalledWith("<svg><rect></rect></svg>");
    // The whole, the diagram alone, its bitmap alone, the whole again.
    expect(createPdf).toHaveBeenCalledTimes(4);
    expect(bytes).toBeInstanceOf(Uint8Array);
  });

  it("fails without the raster retry when the fonts cannot be read", async () => {
    vi.doMock("./pdfEngine", () => ({
      loadPdfEngine: async () => {
        throw new Error("fonts unreadable");
      },
    }));
    const rasterizeSvgsInHtml = vi.fn(async (h: string) => h);
    vi.doMock("./rasterize", () => ({ rasterizeSvgsInHtml }));

    const { buildPdf: build } = await import("./pdf");
    await expect(build("<svg><rect/></svg>", { title: "Doc" })).rejects.toThrow("fonts unreadable");
    expect(rasterizeSvgsInHtml).not.toHaveBeenCalled();
  });

  it("propagates the error when the raster retry also fails", async () => {
    const getBuffer = vi.fn().mockRejectedValue(new Error("engine down"));
    vi.doMock("./pdfEngine", () => ({
      loadPdfEngine: async () => ({ createPdf: () => ({ getBuffer }) }),
    }));
    vi.doMock("./rasterize", () => ({ rasterizeSvgsInHtml: vi.fn(async (h: string) => h) }));

    const { buildPdf: build } = await import("./pdf");
    await expect(build("<p>x</p>", { title: "Doc" })).rejects.toThrow("engine down");
  });
});
