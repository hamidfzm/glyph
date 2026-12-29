import { describe, expect, it } from "vitest";
import { convertHtmlToPdf } from "./htmlToPdf";
import { LINK_COLOR } from "./pdfInline";

interface TaskItem {
  listType?: string;
  margin: [number, number, number, number];
  text?: string[];
  columns: [
    { stack: [{ svg: string }] },
    { text: string[]; margin: [number, number, number, number] },
  ];
}

describe("convertHtmlToPdf", () => {
  it("maps headings and paragraphs to content nodes", () => {
    const content = convertHtmlToPdf("<h1>Title</h1><p>Body</p>");
    expect(content).toHaveLength(2);
  });

  it("emits a list node with one item per <li>, nesting sub-lists", () => {
    const content = convertHtmlToPdf("<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul>");
    const list = content[0] as { ul: unknown[] };
    expect(list.ul).toHaveLength(2);
  });

  it("draws each task's checkbox where its bullet would be, in a tight list and a loose one", () => {
    const list = (open: string, close: string) =>
      `<ul><li>${open}<input type="checkbox" checked disabled> done${close}</li>` +
      `<li>${open}<input type="checkbox" disabled> open${close}</li><li>${open}plain${close}</li></ul>`;
    for (const html of [list("", ""), list("\n<p>", "</p>")]) {
      const { ul } = convertHtmlToPdf(html)[0] as { ul: TaskItem[] };
      const [done, open, plain] = ul;
      expect([done.listType, open.listType, plain.listType]).toEqual(["none", "none", undefined]);
      expect([done, open].map(({ columns }) => columns[1].text.join(""))).toEqual(["done", "open"]);
      // Back by the box's width, with the text clear of it: in line with "plain".
      expect(done.margin[0]).toBeLessThan(0);
      expect(done.columns[1].margin[0]).toBe(-done.margin[0]);
      // A tick on the one that is done alone.
      expect(done.columns[0].stack[0].svg).toContain("<path");
      expect(open.columns[0].stack[0].svg).toContain("<rect");
      expect(open.columns[0].stack[0].svg).not.toContain("<path");
      expect(plain.text).toEqual(["plain"]);
    }
  });

  it("keeps a numbered task's number, and a task's own sub-list", () => {
    const [ol] = convertHtmlToPdf(
      '<ol><li><input type="checkbox"> one<ul><li>sub</li></ul></li></ol>',
    ) as [{ ol: { listType?: string; stack: [TaskItem, { ul: unknown[] }] }[] }];
    const [item] = ol.ol;
    expect(item.listType).toBeUndefined();
    expect(item.stack[0].columns[1].text).toEqual(["one"]);
    expect(item.stack[0].margin[0]).toBe(0);
    expect(item.stack[0].columns[1].margin[0]).toBeGreaterThan(0);
    expect(item.stack[1].ul).toHaveLength(1);
    const [ul] = convertHtmlToPdf(
      '<ul><li><input type="checkbox"> one<ul><li>sub</li></ul></li></ul>',
    ) as unknown as [{ ul: { listType?: string }[] }];
    expect(ul.ul[0].listType).toBe("none");
  });

  it("keeps the styling of a task that starts with a styled word", () => {
    const [node] = convertHtmlToPdf(
      '<ul><li><input type="checkbox"><strong>now</strong> later</li></ul>',
    ) as [{ ul: TaskItem[] }];
    expect(node.ul[0].columns[1].text).toEqual([expect.objectContaining({ bold: true }), " later"]);
  });

  it("leaves a checkbox in the middle of an item where it is", () => {
    const [{ ul }] = convertHtmlToPdf(
      '<ul><li>press <input type="checkbox" checked> to confirm</li></ul>',
    ) as [{ ul: { text: string[] }[] }];
    expect(ul[0].text.join("")).toBe("press [x] to confirm");
  });

  it("writes a checkbox outside a list as text", () => {
    const [node] = convertHtmlToPdf('<p>a <input type="checkbox" checked> b</p>') as [
      { text: string[] },
    ];
    expect(node.text.join("")).toBe("a [x] b");
  });

  it("boxes a note embed in a bordered table with its content inside", () => {
    // A `![[note]]` embed renders as a bordered block on screen; the PDF wraps
    // its content in a single-cell bordered table so it stays distinct. (The
    // source button is stripped by prepareContent before the walker runs.)
    const html =
      '<div class="markdown-embed">' +
      '<div class="markdown-embed__body"><h2>Section</h2><p>embedded body</p></div>' +
      "</div>";
    const content = convertHtmlToPdf(html);
    type BorderLayout = Record<string, () => number | string>;
    const box = content[0] as { table?: { body: unknown[][] }; layout?: BorderLayout };
    expect(box.table).toBeTruthy();
    const layout = box.layout as BorderLayout;
    // The border spec: thin light lines on all sides with cell padding.
    expect(layout.hLineWidth()).toBe(0.75);
    expect(layout.vLineWidth()).toBe(0.75);
    expect(layout.hLineColor()).toBe("#d0d0d0");
    expect(layout.vLineColor()).toBe("#d0d0d0");
    expect(layout.paddingLeft()).toBe(10);
    expect(layout.paddingRight()).toBe(10);
    expect(layout.paddingTop()).toBe(8);
    expect(layout.paddingBottom()).toBe(8);
    const json = JSON.stringify(content);
    expect(json).toContain("Section");
    expect(json).toContain("embedded body");
  });

  it("emits nothing for an empty note embed", () => {
    // An embed whose content produced no blocks contributes no box.
    const content = convertHtmlToPdf('<div class="markdown-embed"></div>');
    expect(JSON.stringify(content)).not.toContain("table");
  });

  it("emits a table node for table markup", () => {
    const content = convertHtmlToPdf("<table><tr><th>H</th></tr><tr><td>1</td></tr></table>");
    expect(content.some((c) => typeof c === "object" && c !== null && "table" in c)).toBe(true);
  });

  it("reduces marked math to its source; a block-level SVG embeds as a vector node", () => {
    const content = convertHtmlToPdf(
      '<p><span data-math-source="x^2"><span class="katex">rendered</span></span></p>' +
        "<svg><path/></svg>",
    );
    const json = JSON.stringify(content);
    expect(json).toContain("x^2");
    expect(json).toContain('"svg"');
  });

  it("skips an SVG at inline position (only block-level SVG embeds)", () => {
    const content = convertHtmlToPdf("<p>before<svg><rect/></svg>after</p>");
    const json = JSON.stringify(content);
    expect(json).toContain("before");
    expect(json).toContain("after");
    expect(json).not.toContain('"svg"');
  });

  it("embeds a data:image/svg+xml image as a vector svg node", () => {
    const markup = '<svg width="90" height="30"><circle r="9"/></svg>';
    const uri = `data:image/svg+xml,${encodeURIComponent(markup)}`;
    const [node] = convertHtmlToPdf(`<p><img src="${uri}"></p>`) as [
      { svg: string; width: number },
    ];
    expect(node.svg).toContain("<circle");
    expect(node.width).toBe(90);

    const base64 = `data:image/svg+xml;base64,${btoa(markup)}`;
    const [b64Node] = convertHtmlToPdf(`<img src="${base64}">`) as [{ svg: string }];
    expect(b64Node.svg).toContain("<circle");
  });

  it("always returns at least one node for empty input", () => {
    expect(convertHtmlToPdf("")).toHaveLength(1);
  });

  it("renders blockquotes, code blocks, and horizontal rules", () => {
    const content = convertHtmlToPdf("<blockquote><p>q</p></blockquote><pre>code\nline</pre><hr>");
    const json = JSON.stringify(content);
    expect(json).toContain("q");
    expect(json).toContain("code");
    expect(json).toContain("canvas");
  });

  it("embeds decodable images and skips unsupported ones", () => {
    const png = new Array(24).fill(0);
    png[0] = 0x89;
    png[1] = 0x50;
    png[19] = 4;
    png[23] = 2;
    let bin = "";
    for (const b of png) bin += String.fromCharCode(b);
    const uri = `data:image/png;base64,${btoa(bin)}`;

    const withImage = convertHtmlToPdf(`<p><img src="${uri}"></p>`);
    expect(JSON.stringify(withImage)).toContain("image");

    const withSvgImage = convertHtmlToPdf('<p><img src="data:image/svg+xml;base64,AAAA"></p>');
    // Unsupported image yields an empty paragraph (no image node).
    expect(JSON.stringify(withSvgImage)).not.toContain('"image"');
  });

  it("renders ordered lists and links", () => {
    const content = convertHtmlToPdf('<ol><li>one</li></ol><p><a href="https://e.com">x</a></p>');
    const json = JSON.stringify(content);
    expect(json).toContain('"ol"');
    expect(json).toContain("https://e.com");
  });

  it("renders top-level text nodes and recurses into containers", () => {
    expect(convertHtmlToPdf("loose text")).toHaveLength(1);
    const nested = convertHtmlToPdf("<div><h2>One</h2><p>Two</p></div>");
    expect(nested).toHaveLength(2);
  });

  it("renders the media fallback as a poster image and the file name", () => {
    const content = convertHtmlToPdf(
      `<p class="markdown-media-fallback"><img src="${pngDataUri()}" alt="clip.mp4"></p>` +
        '<p class="markdown-media-fallback">clip.mp4</p>',
    );
    const json = JSON.stringify(content);
    expect(json).toContain('"image"');
    expect(json).toContain("clip.mp4");
  });

  it("names a video once when its poster cannot be drawn", () => {
    const content = convertHtmlToPdf(
      '<p class="markdown-media-fallback"><img alt="clip.mp4"></p>' +
        '<p class="markdown-media-fallback">clip.mp4</p>',
    );
    expect(JSON.stringify(content).match(/clip\.mp4/g)).toHaveLength(1);
  });

  it("embeds a standalone block-level image", () => {
    const content = convertHtmlToPdf(`<img src="${pngDataUri()}">`);
    expect(JSON.stringify(content)).toContain('"image"');
  });

  it("sizes a capture by its page width, an image by its pixels, and both to fit the page", () => {
    const [capture, authored, wide, tall] = convertHtmlToPdf(
      `<img src="${pngDataUri(400, 50)}" data-capture-width="96">` +
        `<img src="${pngDataUri(40, 20)}" width="300">` +
        `<img src="${pngDataUri(9000, 10)}">` +
        `<img src="${pngDataUri(100, 2000)}">`,
    ) as Array<{ width: number }>;
    expect(capture.width).toBe(96);
    // An author's width attribute is not a capture's: the pixels decide.
    expect(authored.width).toBe(40);
    expect(wide.width).toBe(515);
    // 2000 tall would run off the page, so it shrinks to the page height.
    expect(tall.width).toBeCloseTo(38.1);
  });

  it("covers inline formatting, breaks, comments, and bare anchors", () => {
    const content = convertHtmlToPdf(
      "<p><strong>b</strong><em>i</em><del>s</del><code>c</code>plain" +
        "<br><a>bare</a><!-- comment --><span>span</span></p>",
    );
    expect(content).toHaveLength(1);
    // The strike run carries a lineThrough decoration.
    expect(JSON.stringify(content)).toContain("lineThrough");
  });

  it("leaves the description of a block image it cannot draw", () => {
    const gif = `data:image/gif;base64,${btoa("GIF89a\x03\x00\x05\x00")}`;
    for (const img of ['<img alt="A chart">', `<img src="${gif}" alt="A chart">`]) {
      for (const html of [`<p>${img}</p>`, img]) {
        expect(JSON.stringify(convertHtmlToPdf(html))).toContain('"text":"A chart"');
      }
    }
    expect(convertHtmlToPdf("<p><img></p>")).toEqual([{ text: "" }]);
  });

  it("uses inline image alt text and skips alt-less inline images", () => {
    const withAlt = convertHtmlToPdf('<p>see <img src="https://x/y.png" alt="chart"></p>');
    expect(JSON.stringify(withAlt)).toContain("chart");
    // Alt-less inline image contributes nothing but the surrounding text stays.
    const noAlt = convertHtmlToPdf('<p>see <img src="https://x/y.png"></p>');
    expect(JSON.stringify(noAlt)).toContain("see");
  });

  it("renders a paragraph that is only an undecodable image as empty", () => {
    const content = convertHtmlToPdf('<p><img src="data:image/gif;base64,AAAA"></p>');
    expect(JSON.stringify(content)).not.toContain('"image"');
  });

  it("builds tables with header and data rows, ignoring empty rows", () => {
    const content = convertHtmlToPdf(
      "<table><thead><tr><th>A</th><th>B</th></tr></thead>" +
        "<tbody><tr></tr><tr><td>1</td><td>2</td></tr></tbody></table>",
    );
    const table = content.find(
      (c) => typeof c === "object" && c !== null && "table" in (c as object),
    ) as { table: { body: unknown[] } } | undefined;
    // Header row + one data row; the empty <tr> is dropped.
    expect(table?.table.body).toHaveLength(2);
  });

  it("renders every heading level", () => {
    const content = convertHtmlToPdf(
      "<h1>1</h1><h2>2</h2><h3>3</h3><h4>4</h4><h5>5</h5><h6>6</h6>",
    );
    expect(content).toHaveLength(6);
  });

  it("drops whitespace-only text nodes and empty paragraphs", () => {
    expect(convertHtmlToPdf("   ")).toHaveLength(1); // fallback empty node
    expect(convertHtmlToPdf("<p></p>")).toHaveLength(1);
  });

  it("skips inline SVG and empty math while keeping surrounding text", () => {
    const content = convertHtmlToPdf(
      '<p>a<svg></svg><span data-math-source="   "><span>JUNK</span></span>b</p>',
    );
    const json = JSON.stringify(content);
    expect(json).toContain("a");
    expect(json).toContain("b");
    expect(json).not.toContain("JUNK");
  });

  it("embeds a JPEG block image", () => {
    const content = convertHtmlToPdf(`<p><img src="${jpgDataUri()}"></p>`);
    expect(JSON.stringify(content)).toContain('"image"');
  });

  it("renders a paragraph whose only image is undecodable as empty", () => {
    const content = convertHtmlToPdf('<p><img src="https://example.com/x.png"></p>');
    expect(JSON.stringify(content)).not.toContain('"image"');
  });

  it("nests an ordered sublist in a PDF list", () => {
    const content = convertHtmlToPdf("<ul><li>a<ol><li>b</li></ol></li></ul>");
    expect(JSON.stringify(content)).toContain('"ol"');
  });

  it("handles a table that has only an empty row", () => {
    const content = convertHtmlToPdf("<table><tr></tr></table>");
    const table = content.find(
      (c) => typeof c === "object" && c !== null && "table" in (c as object),
    );
    expect(table).toBeTruthy();
  });

  it("skips comment nodes and renders a blockquote without inner paragraphs", () => {
    expect(convertHtmlToPdf("<!-- c -->text")).toHaveLength(1);
    const quote = convertHtmlToPdf("<blockquote>quote text</blockquote>");
    expect(JSON.stringify(quote)).toContain("quote text");
  });

  it("drops a standalone undecodable image", () => {
    expect(convertHtmlToPdf('<img src="data:image/svg+xml;base64,AAAA">')).toHaveLength(1);
  });

  it("keeps non-list element children of a list item", () => {
    const content = convertHtmlToPdf("<ul><li><strong>bold</strong> text</li></ul>");
    expect(JSON.stringify(content)).toContain("bold");
  });

  it("renders a paragraph whose only image has no src as empty", () => {
    const content = convertHtmlToPdf("<p><img></p>");
    expect(JSON.stringify(content)).not.toContain('"image"');
  });

  it("handles text, comment, and whitespace nodes inside a container", () => {
    const content = convertHtmlToPdf("<div>hello<!-- c --> </div>");
    expect(JSON.stringify(content)).toContain("hello");
  });

  // Rendered math as the math plugin marks it, with glyph markup inside.
  const rendered = '<span class="katex"><span class="katex-html">GLYPH_JUNK</span></span>';
  const inlineMath = (tex: string) => `<span data-math-source="${tex}">${rendered}</span>`;

  it("extracts block math as its source instead of its glyph spans", () => {
    const content = convertHtmlToPdf(
      `<div data-math-source="a^2+b^2" data-math-display=""><span class="katex-display">${rendered}</span></div>`,
    );
    const json = JSON.stringify(content);
    expect(json).toContain("a^2+b^2");
    expect(json).not.toContain("GLYPH_JUNK");
  });

  it("drops block math with an empty source", () => {
    const content = convertHtmlToPdf(
      `<div data-math-source=" " data-math-display="">${rendered}</div>`,
    );
    expect(JSON.stringify(content)).not.toContain("GLYPH_JUNK");
  });

  it("extracts inline math inside a paragraph", () => {
    const content = convertHtmlToPdf(`<p>see ${inlineMath("x_1")} here</p>`);
    const json = JSON.stringify(content);
    expect(json).toContain("x_1");
    expect(json).toContain("see");
    expect(json).not.toContain("GLYPH_JUNK");
  });

  it("drops an empty inline-level element at block position", () => {
    // <span></span> is inline-level with no content → contributes no block.
    expect(convertHtmlToPdf("<span></span>")).toHaveLength(1); // fallback empty node
  });

  it("renders external links as a colored, clickable text leaf", () => {
    const content = convertHtmlToPdf('<p><a href="https://example.com">site</a></p>');
    const json = JSON.stringify(content);
    expect(json).toContain('"link":"https://example.com"');
    expect(json).toContain('"site"');
    expect(json).toContain(LINK_COLOR);
  });

  it("falls back to the URL when an external link has no visible text", () => {
    const content = convertHtmlToPdf('<p><a href="https://example.com"></a></p>');
    expect(JSON.stringify(content)).toContain('"text":"https://example.com"');
  });

  it("renders code blocks as colored runs using inlined token colors", () => {
    const content = convertHtmlToPdf(
      '<pre style="background-color: rgb(40,42,54); color: rgb(248,248,242)">' +
        '<code><span style="color: rgb(255,121,198)">const</span> x = ' +
        '<span style="color: rgb(241,250,140)">1</span>;\n</code></pre>',
    );
    const json = JSON.stringify(content);
    // Keyword + number token colors converted to hex.
    expect(json).toContain("#ff79c6");
    expect(json).toContain("#f1fa8c");
    expect(json).toContain("const");
    // The block background comes from the <pre> (fillColor is a callback).
    const block = content[0] as unknown as { layout: { fillColor: () => string } };
    expect(block.layout.fillColor()).toBe("#282a36");
  });

  it("renders code without inlined colors as plain runs on the default fill", () => {
    const content = convertHtmlToPdf("<pre><code>plain code</code></pre>");
    expect(JSON.stringify(content)).toContain("plain code");
    const block = content[0] as unknown as { layout: { fillColor: () => string } };
    expect(block.layout.fillColor()).toBe("#f4f4f4"); // default fill
  });

  it("passes hex/named code colors through and treats transparent fill as default", () => {
    const hexed = convertHtmlToPdf(
      '<pre style="background-color: rgba(0,0,0,0)"><code>' +
        '<span style="color: #abcdef">tok</span>x\n</code></pre>',
    );
    expect(JSON.stringify(hexed)).toContain("#abcdef");
    const block = hexed[0] as unknown as { layout: { fillColor: () => string } };
    expect(block.layout.fillColor()).toBe("#f4f4f4"); // transparent → default
  });

  it("handles a code block that is empty, has comments, or ends with a blank line", () => {
    expect(convertHtmlToPdf("<pre></pre>")).toHaveLength(1);
    // A trailing newline-only run is dropped; a comment node is ignored.
    const content = convertHtmlToPdf(
      '<pre><code><span style="color:#111">x</span><!-- c -->\n</code></pre>',
    );
    expect(JSON.stringify(content)).toContain("#111");
  });

  it("renders in-page and relative links as plain text (no link node)", () => {
    const content = convertHtmlToPdf('<p><a href="#h">jump</a> <a href="./x.md">rel</a></p>');
    const json = JSON.stringify(content);
    expect(json).toContain("jump");
    expect(json).toContain("rel");
    expect(json).not.toContain('"link"');
  });
});

function jpgDataUri(): string {
  // FFD8 ... SOF0 (FFC0) declaring 9x7, enough for pdfmake to accept it.
  const bytes = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x07, 0x00, 0x09, 0xff, 0xd9];
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:image/jpeg;base64,${btoa(bin)}`;
}

function pngDataUri(width = 4, height = 2): string {
  const png = new Array(24).fill(0);
  png[0] = 0x89;
  png[1] = 0x50;
  png[18] = width >> 8;
  png[19] = width & 0xff;
  png[22] = height >> 8;
  png[23] = height & 0xff;
  let bin = "";
  for (const b of png) bin += String.fromCharCode(b);
  return `data:image/png;base64,${btoa(bin)}`;
}

describe("LINK_COLOR", () => {
  // Both PDF paths draw on white regardless of the app theme, so the light
  // accent is the correct half of the palette; the dark one measures 3.09:1.
  it("stays legible on the white page", () => {
    const channel = (hex: string, at: number) => {
      const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const luminance =
      0.2126 * channel(LINK_COLOR, 1) +
      0.7152 * channel(LINK_COLOR, 3) +
      0.0722 * channel(LINK_COLOR, 5);
    expect(1.05 / (luminance + 0.05)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the link and the style of an inline element that stands alone", () => {
    expect(JSON.stringify(convertHtmlToPdf('<a href="https://a.b">site</a>'))).toContain(
      '"link":"https://a.b"',
    );
    expect(JSON.stringify(convertHtmlToPdf("<em>plan.md</em>"))).toContain('"italics":true');
    expect(JSON.stringify(convertHtmlToPdf("<strong>now</strong>"))).toContain('"bold":true');
  });
});
