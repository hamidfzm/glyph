import { invoke } from "@tauri-apps/api/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TocEntry } from "@/hooks/useTableOfContents";
import { staticRenderers } from "@/lib/plugins/staticRenderers";
import { AI_REPLY_HTML } from "@/test/fixtures/aiReply";
import { mountDocumentBody as setBody } from "@/test/mountDocumentBody";
import { prepareContent } from "./prepareContent";

// Rendering needs a real layout/canvas/WASM engine; mock the helpers so the
// orchestration is testable without them.
const rasterizeElementMock = vi.fn(async (_el: HTMLElement, _width: string) => ({
  src: "data:image/png;base64,MATH",
  width: 120,
}));
vi.mock("./rasterize", () => ({
  PAGE_MEASURE: "686px",
  rasterizeElement: (el: HTMLElement, width: string) => rasterizeElementMock(el, width),
}));
// DOMPurify does not run faithfully under happy-dom (it drops the <svg>
// wrapper), so mock it pass-through and assert the sanitize wiring instead;
// real stripping is DOMPurify's job in the webview.
const sanitizeMock = vi.fn((svg: string, _opts?: { FORBID_TAGS?: string[] }) => svg);
vi.mock("dompurify", () => ({
  default: {
    sanitize: (svg: string, opts?: { FORBID_TAGS?: string[] }) => sanitizeMock(svg, opts),
  },
}));

const ENTRIES: TocEntry[] = [{ id: "intro", text: "Intro", level: 1 }];

// Most assertions only care about the produced HTML.
async function prepareHtml(includeToc = false): Promise<string | null> {
  const result = await prepareContent({ entries: ENTRIES, includeToc });
  return result?.html ?? null;
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("prepareContent", () => {
  it("returns null when there is no rendered body", async () => {
    expect(await prepareContent({ entries: ENTRIES, includeToc: false })).toBeNull();
  });

  it("returns null when the only markdown body is an AI reply", async () => {
    document.body.innerHTML = AI_REPLY_HTML;
    expect(await prepareContent({ entries: ENTRIES, includeToc: false })).toBeNull();
  });

  it("exports the document, not a markdown body rendered ahead of it", async () => {
    document.body.innerHTML = AI_REPLY_HTML;
    setBody("<p>Document</p>");
    expect(await prepareHtml()).toBe("<p>Document</p>");
  });

  it("refuses a document of which any part failed to render", async () => {
    setBody('<p>Fine</p><div><p data-render-error="">Could not display this.</p></div>');
    await expect(prepareHtml()).rejects.toThrow("Could not display this.");
  });

  it("reports the markdown body class", async () => {
    setBody("<p>x</p>");
    expect((await prepareContent({ entries: ENTRIES, includeToc: false }))?.bodyClass).toBe(
      "markdown-body",
    );
  });

  it("reads a plugin view's body and reports its class", async () => {
    setBody("<div class='nb-cell'>cell</div>", "glyph-document-view");
    const result = await prepareContent({ entries: ENTRIES, includeToc: false });
    expect(result?.bodyClass).toBe("glyph-document-view");
    expect(result?.html).toContain("cell");
  });

  it("strips copy buttons and export-ignored elements", async () => {
    setBody(
      `<div class="code-block-wrapper"><button class="code-copy-button">copy</button><pre>code</pre></div>` +
        `<div data-export-ignore="true">hidden</div><p>keep</p>`,
    );
    const html = await prepareHtml();
    expect(html).not.toContain("code-copy-button");
    expect(html).not.toContain("hidden");
    expect(html).toContain("<pre>code</pre>");
    expect(html).toContain("keep");
  });

  it("strips every in-content tool button while keeping the content around it", async () => {
    // Heading anchors and the note-embed "open source" control are interactive
    // tools; only their surrounding content should survive to the export.
    setBody(
      `<h2 id="s">Title<button type="button" class="heading-anchor" aria-label="Copy link">a</button></h2>` +
        `<div class="markdown-embed"><button type="button" class="markdown-embed__source" aria-label="Open embedded note">o</button>` +
        `<div class="markdown-embed__body"><p>embedded body</p></div></div>`,
    );
    const html = await prepareHtml();
    expect(html).not.toContain("<button");
    expect(html).not.toContain("heading-anchor");
    expect(html).not.toContain("markdown-embed__source");
    // Heading text and embedded content are read-only, so they stay.
    expect(html).toContain("Title");
    expect(html).toContain("embedded body");
  });

  it("disables task-list checkboxes so exports aren't interactive", async () => {
    setBody(
      `<ul class="contains-task-list"><li class="task-list-item">` +
        `<input type="checkbox" checked> done</li></ul>`,
    );
    const html = await prepareHtml();
    expect(html).toContain("disabled");
    // The checked state is preserved, only the interactivity is removed.
    expect(html).toContain("checked");
  });

  it("exports a checkbox as it stands, not as it was first drawn", async () => {
    setBody('<input type="checkbox" checked><input type="checkbox">');
    const [first, second] = document.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    // The property alone, as React sets it when a task is toggled.
    first.checked = false;
    second.checked = true;
    const html = await prepareHtml();
    const states = Array.from(
      new DOMParser().parseFromString(html ?? "", "text/html").querySelectorAll("input"),
      (box) => box.hasAttribute("checked"),
    );
    expect(states).toEqual([false, true]);
  });

  it("opens external links in a new tab but leaves in-page links alone", async () => {
    setBody(
      `<a href="https://example.com">ext</a>` +
        `<a href="#section">jump</a>` +
        `<a href="./other.md">rel</a>`,
    );
    const html = await prepareHtml();
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    // The in-page anchor is untouched.
    expect(html).toMatch(/<a href="#section"[^>]*>jump<\/a>/);
  });

  it("inlines code token colors when requested (PDF)", async () => {
    // Inline styles are reflected by getComputedStyle, so the copy is observable.
    // The second <pre> has no <code>, exercising that fallback.
    setBody(
      '<pre style="background-color: rgb(40, 42, 54)"><code style="color: rgb(248, 248, 242)">' +
        '<span style="color: rgb(255,0,0)">kw</span> x</code></pre>' +
        "<pre>raw block</pre>",
    );
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    // Token color preserved, and the block background comes from <pre> (not the
    // transparent <code>) so dark code themes get a dark box, not a light one.
    expect(result?.html).toContain("rgb(255, 0, 0)");
    expect(result?.html).toContain("rgb(40, 42, 54)");
  });

  it("reads code colors as the light theme draws them, then restores dark mode", async () => {
    const style = document.createElement("style");
    style.textContent =
      "pre { background-color: rgb(250, 250, 250); } .dark pre { background-color: rgb(30, 30, 30); }";
    document.head.append(style);
    document.documentElement.classList.add("dark");
    try {
      setBody("<pre><code>x</code></pre>");
      const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
      expect(result?.html).toContain("rgb(250, 250, 250)");
      expect(result?.html).not.toContain("rgb(30, 30, 30)");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    } finally {
      style.remove();
      document.documentElement.classList.remove("dark");
    }
  });

  it("rasterizes block math and swaps a plugin diagram for its light vector SVG for PDF", async () => {
    rasterizeElementMock.mockClear();
    const dispose = staticRenderers.register({
      language: "puml",
      renderStatic: async () => '<svg data-diagram="light"></svg>',
    });
    setBody(
      '<div data-math-source="m" data-math-display=""><span class="katex-display">math</span></div>' +
        '<div data-fenced-language="puml" data-fenced-source="a"><svg data-dark="1"></svg></div>',
    );
    try {
      const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
      expect(rasterizeElementMock).toHaveBeenCalledTimes(1); // block math stays raster
      expect(rasterizeElementMock.mock.lastCall?.[1]).toBe("fit-content");
      expect(result?.html).toContain(
        '<img src="data:image/png;base64,MATH" data-capture-width="120">',
      );
      expect(result?.html).toContain('data-diagram="light"'); // inline vector SVG, not a PNG
      expect(result?.html).not.toContain('data-dark="1"');
      expect(result?.html).not.toContain("katex-display");
    } finally {
      dispose();
    }
  });

  it("swaps a plugin block for its sanitized static render for PDF", async () => {
    sanitizeMock.mockClear();
    const dispose = staticRenderers.register({
      language: "puml",
      renderStatic: async (code) => `<svg data-light="${code}"></svg>`,
    });
    setBody('<div data-fenced-language="puml" data-fenced-source="a"><div>dark</div></div>');
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    dispose();
    expect(result?.html).toContain('<svg data-light="a"></svg>');
    expect(result?.html).not.toContain("data-fenced-language");
    expect(sanitizeMock).toHaveBeenCalledWith('<svg data-light="a"></svg>', {
      FORBID_TAGS: ["foreignObject"],
    });
  });

  it("strips a plugin block's source and zoom hooks from every export", async () => {
    setBody(
      '<div data-fenced-language="puml" data-fenced-source="secret source">' +
        '<div role="button" tabindex="0" title="Click to zoom" aria-label="Diagram"><svg></svg></div>' +
        "</div>",
    );
    const html = (await prepareContent({ entries: ENTRIES, includeToc: false }))?.html ?? "";
    expect(html).not.toContain("secret source");
    expect(html).not.toContain("data-fenced-language");
    expect(html).not.toContain('role="button"');
    // A labelled render stays a named image.
    expect(html).toContain('role="img"');
    expect(html).not.toContain("tabindex");
    expect(html).not.toContain("Click to zoom");
    // The accessible name stays: it describes the diagram, not the click.
    expect(html).toContain('aria-label="Diagram"');
  });

  it("re-renders a plugin block that carries no source as empty source for PDF", async () => {
    const renderStatic = vi.fn(async () => "<svg></svg>");
    const dispose = staticRenderers.register({ language: "puml", renderStatic });
    try {
      setBody('<div data-fenced-language="puml"><p>dark</p></div>');
      await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
      expect(renderStatic).toHaveBeenCalledWith("");
    } finally {
      dispose();
    }
  });

  it("drops the role from an unlabelled zoomable plugin render in exports", async () => {
    setBody(
      '<div data-fenced-language="puml" data-fenced-source="a"><div role="button"></div></div>',
    );
    const html = (await prepareContent({ entries: ENTRIES, includeToc: false }))?.html ?? "";
    expect(html).not.toContain("role=");
  });

  it("keeps a plugin block as rendered when it has no static render", async () => {
    setBody('<div data-fenced-language="puml" data-fenced-source="a"><p>live</p></div>');
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    expect(result?.html).toContain("<p>live</p>");
  });

  it("puts a plugin block's source in the PDF when its static render fails", async () => {
    const dispose = staticRenderers.register({
      language: "puml",
      renderStatic: async () => {
        throw new Error("bad source");
      },
    });
    try {
      setBody(
        '<div data-fenced-language="puml" data-fenced-source="A -> B"><p>dark</p></div><p>after</p>',
      );
      const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
      // Never the dark live render, and never silently nothing.
      expect(result?.html).not.toContain("dark");
      expect(result?.html).toContain("<pre><code>A -&gt; B</code></pre>");
      expect(result?.html).toContain("after");
    } finally {
      dispose();
    }
  });

  it("rasterizes the right RTL block after a plugin's static render changes the page shape", async () => {
    rasterizeElementMock.mockClear();
    const dispose = staticRenderers.register({
      language: "puml",
      renderStatic: async () => "<p>light one</p><p>light two</p>",
    });
    try {
      setBody(
        '<div data-fenced-language="puml" data-fenced-source="a"><svg></svg></div>' +
          "<p>سلام دنیا</p><p>plain english</p>",
      );
      const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
      expect(rasterizeElementMock).toHaveBeenCalledTimes(1);
      expect(result?.html).toContain("light one");
      expect(result?.html).toContain("light two");
      expect(result?.html).not.toContain("سلام");
      expect(result?.html).toContain("plain english");
    } finally {
      dispose();
    }
  });

  it("captures the block it cloned even if the live body changes mid-export", async () => {
    rasterizeElementMock.mockClear();
    const dispose = staticRenderers.register({
      language: "puml",
      renderStatic: async () => {
        // An edit lands in the live body while the export awaits.
        const typed = document.createElement("p");
        typed.textContent = "typed meanwhile";
        document.querySelector(".markdown-body")?.prepend(typed);
        return "<svg></svg>";
      },
    });
    try {
      setBody(
        '<div data-fenced-language="puml" data-fenced-source="a"><svg></svg></div>' +
          '<p>first</p><p>math <span data-math-source="x">x</span></p><p>last</p>',
      );
      const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
      expect(rasterizeElementMock).toHaveBeenCalledTimes(1);
      expect(rasterizeElementMock.mock.lastCall?.[0].textContent).toBe("math x");
      expect(result?.html).toContain("<p>first</p>");
      expect(result?.html).toContain("<p>last</p>");
      expect(result?.html).not.toContain("typed meanwhile");
    } finally {
      dispose();
    }
  });

  it("rasterizes only marked block math, never a bare katex-display", async () => {
    rasterizeElementMock.mockClear();
    setBody('<span class="katex-display">unmarked</span>');
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    expect(rasterizeElementMock).not.toHaveBeenCalled();
    expect(result?.html).toContain("unmarked");
  });

  it("keeps the original node when math rasterization fails", async () => {
    rasterizeElementMock.mockClear();
    rasterizeElementMock.mockRejectedValueOnce(new Error("canvas tainted"));
    setBody(
      '<div data-math-source="E=mc^2" data-math-display=""><span class="katex-display">E</span></div>',
    );
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    // Fallback: the marked math survives (the walker turns it into its source).
    expect(result?.html).toContain('data-math-source="E=mc^2"');
    expect(result?.html).not.toContain("data:image/png");
  });

  it("rasterizes blocks containing RTL text for PDF (browser bidi is exact)", async () => {
    rasterizeElementMock.mockClear();
    setBody("<p>سلام دنیا</p><p>plain english</p>");
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    expect(rasterizeElementMock).toHaveBeenCalledTimes(1);
    expect(result?.html).toContain("data:image/png;base64,MATH");
    expect(result?.html).not.toContain("سلام");
    // The LTR paragraph stays selectable text.
    expect(result?.html).toContain("plain english");
  });

  it("rasterizes a block with inline math at the page measure (pdfmake has no inline images)", async () => {
    rasterizeElementMock.mockClear();
    setBody(
      '<p>Energy <span data-math-source="E=mc^2"><span class="katex">E</span></span> here</p>' +
        "<p>plain english</p>",
    );
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    expect(rasterizeElementMock).toHaveBeenCalledTimes(1);
    expect(rasterizeElementMock.mock.lastCall?.[1]).toBe("686px");
    expect(result?.html).not.toContain("katex");
    expect(result?.html).toContain('data-capture-width="120"');
    expect(result?.html).toContain("plain english");
  });

  it("rasterizes a list with math in a nested paragraph once, at the list", async () => {
    rasterizeElementMock.mockClear();
    setBody(
      '<ul><li><p>a <span data-math-source="x"><span class="katex">x</span></span></p></li></ul>',
    );
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    expect(rasterizeElementMock).toHaveBeenCalledTimes(1);
    expect(rasterizeElementMock.mock.lastCall?.[0].tagName).toBe("UL");
    expect(result?.html).not.toContain("<ul>");
  });

  it("rasterizes an RTL list once at its outermost block", async () => {
    rasterizeElementMock.mockClear();
    setBody("<ul><li>مورد یک</li><li>مورد دو</li></ul>");
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    expect(rasterizeElementMock).toHaveBeenCalledTimes(1);
    expect(result?.html).not.toContain("<ul>");
  });

  it("keeps a list as text when its only RTL text is a plugin block's app-only part, such as a map's note", async () => {
    rasterizeElementMock.mockClear();
    setBody(
      '<ul><li>English item <div data-fenced-language="geojson"><div data-export-ignore="">نقشه بدون پس‌زمینه</div></div></li></ul>',
    );
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    expect(rasterizeElementMock).not.toHaveBeenCalled();
    expect(result?.html).toContain("<ul><li>English item <div></div></li></ul>");
  });

  it("still captures a block whose RTL text is a media file's print name", async () => {
    rasterizeElementMock.mockClear();
    setBody('<p>clip <span class="markdown-media-print" data-export-ignore="">فیلم.mp4</span></p>');
    await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    expect(rasterizeElementMock).toHaveBeenCalledTimes(1);
  });

  it("keeps RTL code blocks as text (never rasterized)", async () => {
    rasterizeElementMock.mockClear();
    setBody("<pre>msg = 'سلام'</pre>");
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    expect(rasterizeElementMock).not.toHaveBeenCalled();
    expect(result?.html).toContain("سلام");
  });

  it("keeps the original block when RTL rasterization fails", async () => {
    rasterizeElementMock.mockClear();
    rasterizeElementMock.mockRejectedValueOnce(new Error("canvas tainted"));
    setBody("<p>سلام دنیا</p>");
    const result = await prepareContent({ entries: ENTRIES, includeToc: false, pdf: true });
    expect(result?.html).toContain("سلام دنیا");
  });

  it("leaves RTL text alone for non-PDF exports", async () => {
    rasterizeElementMock.mockClear();
    setBody("<p>سلام دنیا</p>");
    const result = await prepareContent({ entries: ENTRIES, includeToc: false });
    expect(rasterizeElementMock).not.toHaveBeenCalled();
    expect(result?.html).toContain("سلام دنیا");
  });

  it("does not touch math or diagrams for non-PDF exports", async () => {
    rasterizeElementMock.mockClear();
    const renderStatic = vi.fn(async () => "<svg></svg>");
    const dispose = staticRenderers.register({ language: "puml", renderStatic });
    setBody(
      '<div data-math-source="m" data-math-display=""><span class="katex-display">math</span></div>' +
        '<div data-fenced-language="puml" data-fenced-source="a"><svg></svg></div>',
    );
    try {
      await prepareContent({ entries: ENTRIES, includeToc: false });
      expect(rasterizeElementMock).not.toHaveBeenCalled();
      expect(renderStatic).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it("injects a table of contents when requested", async () => {
    setBody("<h1>Intro</h1>");
    const html = await prepareHtml(true);
    expect(html).toContain('class="print-toc"');
    expect(html).toContain('href="#intro"');
  });

  it("omits the toc when includeToc is false", async () => {
    setBody("<h1>Intro</h1>");
    expect(await prepareHtml(false)).not.toContain("print-toc");
  });

  it("leaves already-inlined data URIs untouched", async () => {
    setBody(`<img src="data:image/png;base64,AAAA" alt="x">`);
    expect(await prepareHtml()).toContain("data:image/png;base64,AAAA");
  });

  it("inlines fetched images as data URIs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
      })),
    );
    setBody(`<img src="https://example.com/pic.png" alt="x">`);
    const html = await prepareHtml();
    expect(html).toContain("data:image/png;base64,");
    expect(html).not.toContain("https://example.com/pic.png");
  });

  it("inlines svg <image> hrefs as data URIs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
      })),
    );
    setBody(`<svg><image href="asset://localhost/ws/icon.png"></image></svg>`);
    const html = await prepareHtml();
    expect(html).toContain('href="data:image/png;base64,');
    expect(html).not.toContain("asset://localhost");
  });

  it("packs an image the page made itself", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: true, blob: async () => new Blob(["png-bytes"]) }));
    setBody('<img src="blob:http://localhost/1">');
    expect(await prepareHtml()).toMatch(/<img src="data:/);
  });

  it("leaves a relative image that never resolved as written", async () => {
    // Fetched from the app's page, it answers with the app's own index.html.
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    setBody('<img src="pic.png" alt="unsaved">');
    expect(await prepareHtml()).toContain('src="pic.png"');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("leaves the original src when the fetch is not ok", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false })),
    );
    setBody(`<img src="https://example.com/missing.png">`);
    expect(await prepareHtml()).toContain("https://example.com/missing.png");
  });

  it("leaves the original src when the fetch throws", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network");
      }),
    );
    setBody(`<img src="https://example.com/err.png">`);
    expect(await prepareHtml()).toContain("https://example.com/err.png");
  });

  it("keeps the description of a local image it cannot read, and not its path", async () => {
    vi.mocked(invoke).mockRejectedValueOnce("Failed to read file");
    setBody(`<img src="asset://localhost/ws/gone.png" alt="A chart">`);
    expect(await prepareHtml()).toBe('<img alt="A chart">');
  });

  it("degrades media to its name and inlines the poster frame", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
      })),
    );
    setBody(
      `<video src="asset://localhost/ws/clip.mp4" poster="asset://localhost/ws/cover.png"` +
        ` data-media-path="/ws/clip.mp4"></video>`,
    );

    const html = await prepareHtml();

    expect(html).not.toContain("<video");
    // The exact paragraph: `toContain("clip.mp4")` alone would also match the
    // poster's alt, and `not.toContain("<a")` would match `<audio` too.
    expect(html).toContain('<p class="markdown-media-fallback"><em>clip.mp4</em></p>');
    expect(html).not.toContain("<a ");
    // The fallback poster rides the image pass, so no asset: URL survives.
    expect(html).toContain("data:image/png;base64,");
    expect(html).not.toContain("data-media-path");
  });

  it("packages media into the returned list when a limit allows it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        headers: new Headers({ "content-length": "3" }),
        arrayBuffer: async () => new ArrayBuffer(3),
        blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
      })),
    );
    setBody(
      `<video src="asset://localhost/ws/clip.mp4" poster="asset://localhost/ws/cover.png"` +
        ` data-media-path="/ws/clip.mp4"></video>`,
    );

    const result = await prepareContent({
      entries: ENTRIES,
      includeToc: false,
      mediaLimit: 1024,
    });

    expect(result?.media).toHaveLength(1);
    expect(result?.html).toContain("<video");
    expect(result?.html).toContain(`src="${result?.media[0].href}"`);
    expect(result?.html).toContain('poster="data:image/png;base64,');
  });

  it("strips the print stand-in, so an export names the media once", async () => {
    setBody(
      `<video src="asset://localhost/ws/clip.mp4" data-media-path="/ws/clip.mp4"></video>` +
        `<span class="markdown-media-print" data-export-ignore>clip.mp4</span>`,
    );

    const html = (await prepareContent({ entries: [], includeToc: false }))?.html ?? "";

    expect(html).not.toContain("markdown-media-print");
    expect(html.match(/clip\.mp4/g)).toHaveLength(1);
  });
});
