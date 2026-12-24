import { act, render } from "@testing-library/react";
import GithubSlugger from "github-slugger";
import remarkMath from "remark-math";
import { describe, expect, it, vi } from "vitest";
import { loadGemoji } from "@/components/markdown/lazyGemoji";
import { MarkdownContent } from "@/components/markdown/MarkdownContent";
import { PluginsContext } from "@/contexts/PluginsContext";
import type { TocEntry } from "@/hooks/useTableOfContents";
import { createRegistry } from "@/lib/plugins/registry";
import type { MarkdownPlugin } from "@/lib/plugins/types";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import { markdownOutline } from "./outline";
import { buildRemarkPlugins } from "./pipeline";

function outlineOf(markdown: string, extra: readonly MarkdownPlugin[] = []): TocEntry[] {
  return markdownOutline(markdown, buildRemarkPlugins({ extra }));
}

function headingsIn(container: HTMLElement): TocEntry[] {
  const headings = Array.from(container.querySelectorAll("h1, h2, h3, h4, h5, h6"));
  return headings.map(({ id, tagName, textContent }) => ({
    id,
    text: String(textContent).replace(/\s+/g, " ").trim(),
    level: Number(tagName.charAt(1)),
  }));
}

function viewerHeadings(markdown: string): TocEntry[] {
  return headingsIn(render(<MarkdownContent content={markdown} />).container);
}

describe("markdownOutline", () => {
  it.each<[string, string, string[]]>([
    ["a link", "# [Setup](./setup.md)", ["setup"]],
    ["emphasis", "# _Draft_ notes", ["draft-notes"]],
    ["an entity", "# R&amp;D", ["rd"]],
    ["code and bold", "# The `cli` **flag**", ["the-cli-flag"]],
    ["a setext heading before its duplicate", "Plain\n===\n\n# Plain", ["plain", "plain-1"]],
    ["a setext heading over two lines", "Two *long*\nlines\n---", ["two-longlines"]],
    ["a reference link", "## [1.2.0] - today\n\n[1.2.0]: /r", ["120---today"]],
    ["a bracket with no definition", "## [1.2.0] - today", ["120---today"]],
    ["a wikilink", "# See [[Note#Part|the note]]", ["see-the-note"]],
    ["an image beside text", "# ![Logo](logo.png) Glyph", ["-glyph"]],
    ["an escape", "# 1\\. First \\*step\\*", ["1-first-step"]],
    ["an autolink", "# www.example.com", ["wwwexamplecom"]],
    ["strikethrough", "# ~~Old~~ new", ["old-new"]],
    ["inline HTML", "# Press <kbd>Ctrl</kbd>", ["press-ctrl"]],
    ["a raw HTML heading", '<h1 align="center">Glyph</h1>\n\n# Glyph', ["glyph", "glyph-1"]],
    ["a raw HTML heading with its own id", '<h2 id="own">Title</h2>', ["own"]],
    ["a heading in a quote", "> # Same\n\n# Same", ["same", "same-1"]],
    ["a heading in a list", "- # Same\n\n# Same", ["same", "same-1"]],
    ["an indented heading", "   # Title", ["title"]],
    ["a heading behind a BOM", "\uFEFF# Title", ["title"]],
    ["CRLF endings", "# One\r\n\r\nTwo\r\n---\r\n", ["one", "two"]],
    [
      "non-Latin text",
      "# یادداشت‌های *فارسی*\n# 日本語の見出し",
      ["یادداشتهای-فارسی", "日本語の見出し"],
    ],
    ["an empty heading before a symbol", "#\n\n# ???", ["", "-1"]],
  ])("gives %s the id and text the viewer renders", (_, markdown, ids) => {
    const headings = viewerHeadings(markdown);
    expect(headings.map((heading) => heading.id)).toEqual(ids);
    expect(outlineOf(markdown)).toEqual(headings.filter((heading) => heading.text));
  });

  it("gives an emoji heading the id and text the viewer first renders, once emoji have loaded", async () => {
    const gemojiPlugin = await loadGemoji();
    const headings = viewerHeadings("# Launch :rocket: plan");
    expect(headings).toEqual([{ id: "launch--plan", text: "Launch 🚀 plan", level: 1 }]);
    const remarkPlugins = buildRemarkPlugins({ gemojiPlugin });
    expect(markdownOutline("# Launch :rocket: plan", remarkPlugins)).toEqual(headings);
    await act(async () => {});
  });

  it("gives a heading with plugin syntax the id and text the viewer renders", () => {
    const remarkPlugins = createRegistry<MarkdownPlugin>();
    remarkPlugins.register(remarkMath);
    const { container } = render(
      <PluginsContext.Provider value={pluginsContextValue({ remarkPlugins })}>
        <MarkdownContent content="# Sum $a_1 + b_1$" />
      </PluginsContext.Provider>,
    );
    const headings = headingsIn(container);
    expect(headings).toEqual([{ id: "sum-a_1--b_1", text: "Sum a_1 + b_1", level: 1 }]);
    expect(outlineOf("# Sum $a_1 + b_1$", [remarkMath])).toEqual(headings);
  });

  it.each([
    ["frontmatter", "---\n# comment\ntitle: T\n---\n\n# Real"],
    ["a fence", "```sh\n# comment\n```\n\n# Real"],
    ["a longer fence around a fence", "````md\n```\n# comment\n```\n# still\n````\n\n# Real"],
    ["a fence in a list", "1. Step\n\n   ```sh\n   # comment\n   ```\n\n# Real"],
    ["an HTML comment", "<!--\n# comment\n-->\n\n# Real"],
    ["indented code", "    # comment\n\n# Real"],
  ])("leaves a # line in %s out", (_, markdown) => {
    expect(outlineOf(markdown)).toEqual([{ id: "real", text: "Real", level: 1 }]);
  });

  it("leaves out the footnotes label, which the viewer hides", () => {
    const markdown = "# Title[^1]\n\n[^1]: note";
    const [title, label] = viewerHeadings(markdown);
    expect(label.text).toBe("Footnotes");
    expect(outlineOf(markdown)).toEqual([title]);
  });

  it("leaves out a heading inside something the viewer hides", () => {
    expect(outlineOf('<div class="sr-only">\n\n## Hidden\n\n</div>\n\n# Title')).toEqual([
      { id: "title", text: "Title", level: 1 },
    ]);
  });

  it("puts a space where a line break separates words", () => {
    expect(outlineOf("<h1>Glyph<br>Viewer</h1>")[0].text).toBe("Glyph Viewer");
  });

  it("leaves out a heading whose id is empty, which nothing can link to", () => {
    expect(outlineOf("# 🚀\n\n# Title").map((entry) => entry.id)).toEqual(["title"]);
  });

  it("leaves out a heading with no text", () => {
    expect(outlineOf("# ![Logo](logo.png)\n\n# Title").map((entry) => entry.text)).toEqual([
      "Title",
    ]);
  });

  it("lists only the first heading with an id", () => {
    expect(outlineOf('<h2 id="setup">First</h2>\n\n## Setup\n\n## Other')).toEqual([
      { id: "setup", text: "First", level: 2 },
      { id: "other", text: "Other", level: 2 },
    ]);
  });

  it("leaves out a heading whose id an earlier one has, even with no text of its own", () => {
    const markdown = '<h2 id="setup"><img src="a.png"></h2>\n\n## Setup\n\n## Other';
    expect(outlineOf(markdown).map((entry) => entry.id)).toEqual(["other"]);
  });

  it("is empty for a document nested deeper than the viewer shows", () => {
    expect(outlineOf("<h1>Deep<div>".repeat(300))).toEqual([]);
  });

  it("refuses a too deep document before reading its nested headings", () => {
    const slug = vi.spyOn(GithubSlugger.prototype, "slug");
    expect(outlineOf("<h1>Deep<div>".repeat(300))).toEqual([]);
    expect(slug).not.toHaveBeenCalled();
    outlineOf("# Title");
    expect(slug).toHaveBeenCalled();
    slug.mockRestore();
  });

  it("is empty for a document the pipeline cannot process", () => {
    const failing: MarkdownPlugin = () => () => {
      throw new Error("plugin");
    };
    expect(outlineOf("# Title", [failing])).toEqual([]);
  });
});
