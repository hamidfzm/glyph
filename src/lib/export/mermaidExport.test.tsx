// @vitest-environment jsdom
// Mermaid diagrams through the real renderer, sanitizer and export paths. The
// real DOMPurify needs jsdom (under happy-dom it drops the <svg>), and Mermaid's
// layout needs a real engine, so its output comes from a fixture.
import { invoke } from "@tauri-apps/api/core";
import { render, waitFor } from "@testing-library/react";
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PluginFencedBlock } from "@/components/markdown/PluginFencedBlock";
import { staticRenderers } from "@/lib/plugins/staticRenderers";
import type { FencedRendererContribution } from "@/lib/plugins/types";
import { createMermaidRenderer } from "@/plugins/core/mermaid/createMermaidRenderer";
import { mountDocumentBody } from "@/test/mountDocumentBody";
import { runCliDocumentExport } from "./cliDocumentExport";
import { exportDocument } from "./exportDocument";
import { prepareContent } from "./prepareContent";
import type { ExportFormat } from "./writeExport";

let theme: unknown;
const failingThemes = new Set<unknown>();

vi.mock("mermaid", () => ({
  default: {
    initialize: (config: { theme?: string }) => {
      theme = config.theme;
    },
    render: async (id: string) => {
      if (failingThemes.has(theme)) throw new Error("parse error");
      return {
        svg: [
          `<svg id="${id}" xmlns="http://www.w3.org/2000/svg" data-drawn="${theme}">`,
          `<style>#${id} .label{color:#ccc;}</style><marker id="${id}-arrow"></marker>`,
          `<path marker-end="url(#${id}-arrow)"></path>`,
          '<foreignObject width="40" height="24"><div>',
          '<span class="nodeLabel">Start</span><img src="x" onerror="alert(1)">',
          '<script>alert(2)</script><a href="https://attacker.example">Open</a>',
          "</div></foreignObject></svg>",
        ].join(""),
      };
    },
  },
}));

const builtBodies: Record<string, string> = {};
vi.mock("./pdf", () => ({
  buildPdf: async (body: string) => {
    builtBodies.pdf = body;
    return new Uint8Array();
  },
}));
vi.mock("./docx", () => ({
  buildDocx: async (body: string) => {
    builtBodies.docx = body;
    return new Uint8Array();
  },
}));

const i18n = { t: (key: string) => key, onLanguageChange: () => () => {} };
const mermaidRenderer: FencedRendererContribution = {
  language: "mermaid",
  render: createMermaidRenderer(i18n),
};

// Distinct per test: the plugin caches a render by theme and source.
let source = 0;

/** Put a diagram on screen, after one of `before` with the same source. */
async function showDiagram(appTheme: "light" | "dark", before?: FencedRendererContribution) {
  document.documentElement.classList.toggle("dark", appTheme === "dark");
  const props = { code: `graph TD; A-->B${source++}`, openLightbox: vi.fn() };
  const { container } = render(
    <>
      {before && <PluginFencedBlock renderer={before} {...props} />}
      <PluginFencedBlock renderer={mermaidRenderer} {...props} />
    </>,
    { container: mountDocumentBody() },
  );
  await waitFor(() => expect(container.querySelector('[aria-busy="true"]')).toBeNull());
}

const META = { title: "Doc", baseName: "doc" };

async function exportTo(format: ExportFormat): Promise<void> {
  await exportDocument(format, "/out/doc", META, { entries: [], includeToc: false });
}

function written(command: string): { content: string; contents: number[] } {
  const call = vi.mocked(invoke).mock.calls.find(([name]) => name === command);
  return call?.[1] as { content: string; contents: number[] };
}

function writtenHtml(): Document {
  return new DOMParser().parseFromString(written("write_file").content, "text/html");
}

async function writtenChapter(): Promise<Document> {
  const zip = await JSZip.loadAsync(new Uint8Array(written("write_binary_file").contents));
  const chapter = await zip.file("OEBPS/chapter.xhtml")?.async("string");
  return new DOMParser().parseFromString(chapter ?? "", "application/xhtml+xml");
}

/** The theme each diagram in `root` was drawn in, with the one it stands for. */
function diagrams(root: ParentNode): [string | undefined, string | null][] {
  return Array.from(root.querySelectorAll("svg"), (svg) => [
    svg.closest("[data-render-theme]")?.getAttribute("data-render-theme") ?? undefined,
    svg.getAttribute("data-drawn"),
  ]);
}

beforeEach(() => {
  vi.mocked(invoke).mockReset().mockResolvedValue(undefined);
  failingThemes.clear();
});

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.className = "";
});

describe("a Mermaid diagram in exported HTML", () => {
  it.each(["light", "dark"] as const)(
    "carries both renderings when the app is %s",
    async (appTheme) => {
      await showDiagram(appTheme);
      await exportTo("html");
      expect(diagrams(writtenHtml())).toEqual([
        ["light", "default"],
        ["dark", "dark"],
      ]);
    },
  );

  it("switches them by the document's theme class, with no script but the theme's", async () => {
    await showDiagram("light");
    await exportTo("html");
    const doc = writtenHtml();
    expect(doc.querySelector("style")?.textContent).toContain(
      'html.dark [data-render-theme="dark"] { display: block; }',
    );
    expect(doc.scripts).toHaveLength(1);
    expect(doc.scripts[0].textContent).toContain("glyph-export-theme");
  });

  it("gives the two renderings no id in common", async () => {
    await showDiagram("light");
    await exportTo("html");
    const ids = Array.from(writtenHtml().querySelectorAll("svg, svg [id]"), (el) => el.id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
  });

  it("sanitizes both renderings as the one on screen, keeping their labels", async () => {
    await showDiagram("light");
    await exportTo("html");
    const svgs = Array.from(writtenHtml().querySelectorAll("svg"));
    expect(svgs.map((svg) => svg.querySelector(".nodeLabel")?.textContent)).toEqual([
      "Start",
      "Start",
    ]);
    expect(svgs.some((svg) => svg.querySelector("script, a, [onerror]"))).toBe(false);
  });

  it("names both renderings as images, with no zoom control left", async () => {
    await showDiagram("light");
    await exportTo("html");
    const doc = writtenHtml();
    const named = Array.from(doc.querySelectorAll(".mermaid-diagram"), (el) => [
      el.getAttribute("role"),
      el.getAttribute("aria-label"),
    ]);
    expect(named).toEqual([
      ["img", "glyph.core.mermaid:label"],
      ["img", "glyph.core.mermaid:label"],
    ]);
    expect(doc.querySelector("[data-render-theme] [tabindex], [data-drawn-theme]")).toBeNull();
  });

  it("stays as it is on screen when the other theme fails to render", async () => {
    await showDiagram("dark");
    failingThemes.add("default");
    await exportTo("html");
    expect(diagrams(writtenHtml())).toEqual([[undefined, "dark"]]);
  });

  it("keeps the failure and source on screen for a diagram that does not parse", async () => {
    failingThemes.add("default").add("dark");
    await showDiagram("light");
    await exportTo("html");
    const doc = writtenHtml();
    expect(doc.querySelectorAll(".mermaid-error")).toHaveLength(1);
    expect(doc.querySelector(".mermaid-error code")?.textContent).toContain("graph TD; A-->B");
  });

  it.each(["d2", "mermaid"])("leaves another plugin's %s diagram alone", async (language) => {
    const mount = vi.fn((el: HTMLElement) => {
      el.innerHTML = '<div><svg data-drawn="other"></svg></div>';
    });
    await showDiagram("light", { language, render: { mount } });
    await exportTo("html");
    expect(diagrams(writtenHtml())).toEqual([
      [undefined, "other"],
      ["light", "default"],
      ["dark", "dark"],
    ]);
    expect(mount).toHaveBeenCalledTimes(1);
  });

  it("is drawn in each of two blocks with the same source", async () => {
    await showDiagram("light", mermaidRenderer);
    await exportTo("html");
    expect(diagrams(writtenHtml())).toEqual([
      ["light", "default"],
      ["dark", "dark"],
      ["light", "default"],
      ["dark", "dark"],
    ]);
  });

  it("is the same from the command line", async () => {
    await showDiagram("dark");
    await runCliDocumentExport({ input: "/ws/doc.md", format: "html", output: "/out" }, () => ({
      entries: [],
      includeToc: false,
      content: "# Doc",
      epubMediaLimit: 0,
    }));
    expect(diagrams(writtenHtml())).toEqual([
      ["light", "default"],
      ["dark", "dark"],
    ]);
  });
});

describe("a Mermaid diagram in an exported EPUB", () => {
  it.each(["light", "dark"] as const)("is light when the app is %s", async (appTheme) => {
    await showDiagram(appTheme);
    await exportTo("epub");
    expect(diagrams(await writtenChapter())).toEqual([["light", "default"]]);
  });

  it("is light from the command line", async () => {
    await showDiagram("dark");
    await runCliDocumentExport({ input: "/ws/doc.md", format: "epub", output: "/out" }, () => ({
      entries: [],
      includeToc: false,
      content: "# Doc",
      epubMediaLimit: 0,
    }));
    expect(diagrams(await writtenChapter())).toEqual([["light", "default"]]);
  });
});

describe("a Mermaid diagram elsewhere", () => {
  it("is drawn once for PDF, by the static render", async () => {
    const dispose = staticRenderers.register({
      language: "mermaid",
      renderStatic: async () => '<svg data-drawn="static"></svg>',
    });
    try {
      await showDiagram("dark");
      await exportTo("pdf");
      expect(builtBodies.pdf.match(/<svg/g)).toHaveLength(1);
      expect(builtBodies.pdf).toContain('data-drawn="static"');
    } finally {
      dispose();
    }
  });

  it("goes to DOCX and to plugin exporters as it is on screen, once", async () => {
    await showDiagram("dark");
    await exportTo("docx");
    const prepared = await prepareContent({ entries: [], includeToc: false });
    for (const body of [builtBodies.docx, prepared?.html ?? ""]) {
      const doc = new DOMParser().parseFromString(body, "text/html");
      expect(diagrams(doc)).toEqual([[undefined, "dark"]]);
    }
  });
});
