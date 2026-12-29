import rehypeStringify from "rehype-stringify";
import { describe, expect, it } from "vitest";
import { buildProcessor, buildRehypePlugins, buildRemarkPlugins } from "./pipeline";
import { MAX_LAYOUTS, rehypeLayoutLimit } from "./rehypeLayoutLimit";

const render = (html: string) =>
  String(
    buildProcessor(buildRemarkPlugins({}), buildRehypePlugins({}))
      .use(rehypeStringify)
      .processSync(html),
  ).replaceAll("&#x27;", "'");

/** The innermost of `count` nested elements, as it is rendered. */
function innermost(attributes: string, count: number, tag = "div"): string {
  const html = render(`<div>${`<${tag} ${attributes}>`.repeat(count)}deepest`);
  return html.slice(0, html.indexOf("deepest")).match(/<[^<]*$/)?.[0] ?? "";
}

describe("rehypeLayoutLimit", () => {
  it.each([
    "display:grid",
    "display:inline-grid",
    "grid-template-columns:1fr 1fr",
    "padding:1%",
    "margin-left:1%",
    "height:100%",
    "max-height:50%",
    "position:sticky",
    "aspect-ratio:1",
    "border-radius:9px",
    "zoom:50%",
    // What can stand for one of those.
    "padding:inherit",
    "width:calc(50% + 1px)",
    "display:inl\\69ne-grid",
    "DISPLAY:GRID",
  ])("drops %s past the limit, and keeps it up to there", (style) => {
    expect(innermost(`style="${style}"`, MAX_LAYOUTS)).toBe(`<div style="${style}">`);
    expect(innermost(`style="${style}"`, MAX_LAYOUTS + 1)).toBe('<div style="">');
  });

  it.each([
    "columns:2",
    "column-count:1",
    "COLUMNS:2",
    "-webkit-column-width:9px",
    "writing-mode:vertical-rl",
    "-webkit-writing-mode:vertical-rl",
    "-webkit-column-axis:vertical",
    "column-height:10px",
    "overflow:-webkit-paged-x",
    "overflow-y:auto -webkit-paged-y",
    "overflow:-webkit-p\\61ged-x",
    "overflow:var(--x)",
    "overflowX:-webkit-paged-x",
    "text-wrap:balance",
    "-webkit-line-grid:x",
    "all:inherit",
    "made-up:1",
    // The app's own classes read it, so it can make a percentage of any of them.
    "--spacing:1%",
    "text-wrap-style:pretty",
    // What can stand for any value.
    "color:var(--x)",
    "font:ENV(x,red)",
    "background-clip:attr(title type(*))",
    "border:inherit(--x)",
    "color:\\76 ar(--x)",
    // What an engine, or React's style object, reads as one of those.
    "/**/columns:2",
    "col/**/umns:2",
    "/*;color:*/columns:2",
    "//**/*;color:*/columns:2",
    "\\63olumns:2",
    // What a browser and React's parser end in different places.
    "font:x(a'b);columns:2;color:x(c'd)",
    "font:'url(';columns:2;color:')'",
    "font:a\\';columns:2;color:'",
    "color:red}columns:2",
    "font:'&#8232;;columns:2;'",
    "font:&quot;&#8233;;columns:2;&quot;",
    "background:url(data:image/svg+xml,x)",
    "background-image:url('da\tta:IMAGE/SVG+XML;base64,x')",
    "list-style:url(data:text/xml,x)",
    "color:x(;columns:2",
    "color:x)y(;columns:2",
    "columnCount:2",
    "webkitColumns:2",
    "cssText:columns:2",
  ])("never keeps %s", (style) => {
    expect(render(`<div style="color:red;${style}">text</div>`)).toBe(
      '<div style="color:red">text</div>',
    );
  });

  it("counts a height in percent that is an attribute, and leaves other sizes", () => {
    const table = (count: number) =>
      render(`<div>${'<table height="100%"><tr><td>'.repeat(count)}deepest`);
    expect(table(MAX_LAYOUTS).split('height="100%"')).toHaveLength(MAX_LAYOUTS + 1);
    expect(table(MAX_LAYOUTS + 1).split('height="100%"')).toHaveLength(MAX_LAYOUTS + 1);
    const sized = '<img src="a.png" width="50%" height="20">';
    expect(render(`<p>${"<span>".repeat(9)}${sized}`)).toContain('width="50%" height="20"');
  });

  it("keeps everyday styles at any depth", () => {
    const style =
      "color:red;background:url(a.png);font-size:90%;line-height:1.5;text-align:center;border:1px solid;" +
      "margin:0 auto;padding:4px 8px!important;width:100%;max-width:600px;height:20px;gap:4px;" +
      "display:flex;flex-wrap:wrap;align-items:center;float:left;position:relative;overflow:auto;" +
      "margin-inline:auto;min-width:3em;text-indent:1em;overflow-x:auto;word-break:break-all;";
    expect(innermost(`style="${style}"`, 40)).toBe(`<div style="${style}">`);
  });

  it("drops only the costly declarations", () => {
    const style = "color:red;display:grid;width:50%";
    expect(innermost(`style="${style}"`, MAX_LAYOUTS + 1)).toBe(
      '<div style="color:red;width:50%">',
    );
  });

  it("keeps an everyday style however it is written", () => {
    for (const style of [
      "Text-Align: center",
      "color: red",
      "overflow: inherit",
      "page-break-after: always",
      "background: url(a.png) red",
      "color: red; ",
      "",
    ]) {
      expect(innermost(`style="${style}"`, 40)).toBe(`<div style="${style}">`);
      expect(innermost(`style="/* a; b */${style}"`, 40)).toBe(`<div style="${style}">`);
    }
  });

  it.each([
    "background:red;-webkit-background-clip:text;color:transparent",
    "background:url(a;b) text red;color:transparent",
    "background:t\\65xt red",
    "background:red;background-clip:text'a'b",
  ])("keeps %s on a heading, and no style around more", (style) => {
    expect(render(`<h1 style="${style}">A <b>title</b></h1>`)).toContain(`style="${style}"`);
    const around = render(`<div style="${style}"><p>A <b>title</b></p></div>`);
    expect(around).toBe('<div style=""><p>A <b>title</b></p></div>');
    const embed = render(`<div style="${style}"><div data-embed-target="Note"></div></div>`);
    expect(embed).toBe('<div style=""><div data-embed-target="Note"></div></div>');
    const other =
      "background:url('text.png') 50% / cover,linear-gradient(90deg,rgb(1 2 3),red);" +
      "background-image:url(a;b.png);font-family:'Open text';cursor:text;";
    expect(render(`<div style="${other}"><p>A <b>title</b></p></div>`)).toContain(other);
  });

  it("reads a long style once, however it is written", () => {
    const parts = ["\\", "/*", "url( ", " ", "a", "a(", "'\"", "--", " --", "! ", ";", ":"];
    for (const part of parts) {
      const style = `background:${part.repeat(200_000)}`;
      const deep = { children: [{ children: [] }] };
      const element = { properties: { style, fill: style }, children: [deep] };
      rehypeLayoutLimit()({ children: [element] });
    }
  });

  it("drops an attribute that can stand for any value, and keeps text", () => {
    const svg = (attributes: string) => `<svg><rect ${attributes}></rect></svg>`;
    expect(render(svg('fill="var(--x)" width="9" color="inherit(--x)"'))).toContain(
      svg('width="9"'),
    );
    const kept = '<img src="if(a).png" alt="var(x) and \\(y)" id="if(a)">';
    expect(render(`<p>${kept}</p>`)).toContain(kept);
    expect(render(svg('fill="url(#a)" transform="rotate(9)"'))).toContain("url(#a)");
  });

  it("makes ruby text nested past the limit plain text", () => {
    const html = render(`<p>${"<ruby>a<rt>b".repeat(MAX_LAYOUTS + 2)}`);
    expect(html.split("<ruby>")).toHaveLength(MAX_LAYOUTS + 1);
    expect(html.split("<span>a<rt>b")).toHaveLength(3);
  });

  it("keeps a value with a semicolon in it whole", () => {
    const style = "background:url(data:image/png;base64,AAAA);color:red";
    expect(innermost(`style="${style};display:grid"`, MAX_LAYOUTS + 1)).toBe(
      `<div style="${style}">`,
    );
  });

  it.each([
    "flex",
    "flex-col",
    "grid",
    "h-full",
    "max-w-[50%]",
    "sticky",
    "blur",
    "rounded-full",
    "nb-row",
    "glyph-canvas-node-file",
    "vlist-t",
    "leaflet-pane",
    "markdown-alert-title",
  ])("counts the app's own class %s, and no class of the document's", (name) => {
    expect(innermost(`class="note ${name}"`, MAX_LAYOUTS)).toBe(`<div class="note ${name}">`);
    expect(innermost(`class="note ${name}"`, MAX_LAYOUTS + 1)).toBe('<div class="note">');
    for (const own of ["note", "container", "row", "flexible", "markdown-alert", "language-js"]) {
      expect(innermost(`class="${own}"`, MAX_LAYOUTS + 1)).toBe(`<div class="${own}">`);
    }
  });

  it("counts nested layouts, not ones beside each other, whatever is between them", () => {
    const beside = '<div style="display:grid">a</div>'.repeat(20);
    expect(render(beside)).toBe(beside);
    const between = '<div style="display:grid"><p style="color:red">'.repeat(MAX_LAYOUTS + 1);
    expect(render(between).split("display:grid")).toHaveLength(MAX_LAYOUTS + 1);
  });

  it("starts from the layouts around the tree, and tells an embed placeholder its own", () => {
    const embed = {
      type: "element",
      properties: { dataEmbedTarget: "Note", dataEmbedLayouts: "0", style: "display:grid" },
    };
    rehypeLayoutLimit({ start: 1 })({ type: "root", children: [embed] });
    expect(embed.properties).toMatchObject({ dataEmbedLayouts: 2, style: "display:grid" });
    rehypeLayoutLimit({ start: MAX_LAYOUTS })({ type: "root", children: [embed] });
    expect(embed.properties).toMatchObject({ dataEmbedLayouts: MAX_LAYOUTS, style: "" });
    // An exported page mounts nothing.
    expect(render('<div data-embed-target="Note"></div>')).not.toContain("layouts");
  });
});
