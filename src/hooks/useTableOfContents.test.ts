import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode, useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PluginsContext } from "@/contexts/PluginsContext";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { markdownOutline } from "@/lib/markdown/outline";
import { createRegistry } from "@/lib/plugins/registry";
import type { MarkdownPlugin } from "@/lib/plugins/types";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import { type TocEntry, useTableOfContents } from "./useTableOfContents";

vi.mock("@/lib/markdown/outline", { spy: true });

interface Props {
  content: string | null;
  path?: string;
  isEditing?: boolean;
}

function useEntries(content: string | null): TocEntry[] {
  return useTableOfContents({ content }).entries;
}

function renderOutline(
  initialProps: Props,
  wrapper?: (props: { children: ReactNode }) => ReactNode,
) {
  return renderHook((props: Props) => useTableOfContents(props), { initialProps, wrapper });
}

function textsOf(entries: TocEntry[]): string[] {
  return entries.map((entry) => entry.text);
}

describe("useTableOfContents", () => {
  it("returns empty array for null content", () => {
    const { result } = renderHook(() => useEntries(null));
    expect(result.current).toEqual([]);
  });

  it("returns empty array for empty string", () => {
    const { result } = renderHook(() => useEntries(""));
    expect(result.current).toEqual([]);
  });

  it("returns empty array for content without headings", () => {
    const { result } = renderHook(() => useEntries("Just some text\nno headings here"));
    expect(result.current).toEqual([]);
  });

  it("parses a single heading", () => {
    const { result } = renderHook(() => useEntries("# Hello World"));
    expect(result.current).toEqual([{ id: "hello-world", text: "Hello World", level: 1 }]);
  });

  it("parses multiple headings at different levels", () => {
    const content = "# Title\n## Section\n### Subsection\n#### Deep";
    const { result } = renderHook(() => useEntries(content));
    expect(result.current).toHaveLength(4);
    expect(result.current[0]).toEqual({ id: "title", text: "Title", level: 1 });
    expect(result.current[1]).toEqual({ id: "section", text: "Section", level: 2 });
    expect(result.current[2]).toEqual({ id: "subsection", text: "Subsection", level: 3 });
    expect(result.current[3]).toEqual({ id: "deep", text: "Deep", level: 4 });
  });

  it("handles headings with special characters", () => {
    const content = "## Hello, World! (2024)";
    const { result } = renderHook(() => useEntries(content));
    expect(result.current[0].id).toBe("hello-world-2024");
  });

  it("handles headings with mixed case", () => {
    const content = "## Getting Started";
    const { result } = renderHook(() => useEntries(content));
    expect(result.current[0].id).toBe("getting-started");
  });

  it("ignores content between headings", () => {
    const content = "# First\nsome text\nparagraph\n## Second\nmore text";
    const { result } = renderHook(() => useEntries(content));
    expect(result.current).toHaveLength(2);
  });

  it("supports h5 and h6", () => {
    const content = "##### H5\n###### H6";
    const { result } = renderHook(() => useEntries(content));
    expect(result.current[0].level).toBe(5);
    expect(result.current[1].level).toBe(6);
  });

  it("memoizes result for same content", () => {
    const content = "# Test";
    const { result, rerender } = renderHook(() => useEntries(content));
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it("ignores # lines inside fenced code blocks", () => {
    const content = "# Title\n```python\n# not a heading\n#also not\n```\n## Real";
    const { result } = renderHook(() => useEntries(content));
    expect(textsOf(result.current)).toEqual(["Title", "Real"]);
  });

  it("handles tilde fences", () => {
    const content = "# Title\n~~~\n# nope\n~~~\n## Real";
    const { result } = renderHook(() => useEntries(content));
    expect(textsOf(result.current)).toEqual(["Title", "Real"]);
  });

  it("strips trailing hashes from closed ATX headings", () => {
    const { result } = renderHook(() => useEntries("## Heading ##"));
    expect(result.current[0]).toEqual({ id: "heading", text: "Heading", level: 2 });
  });

  it("disambiguates duplicate heading slugs (matches GitHub)", () => {
    const content = "## Setup\n## Setup\n## Setup";
    const { result } = renderHook(() => useEntries(content));
    expect(result.current.map((e) => e.id)).toEqual(["setup", "setup-1", "setup-2"]);
  });

  it("counts an empty heading's slug so later ids match the renderer", () => {
    const { result } = renderHook(() => useEntries("# #\n# ???"));
    expect(result.current).toEqual([{ id: "-1", text: "???", level: 1 }]);
  });

  it.each([
    ["a link", "# [Setup](./setup.md)", [{ id: "setup", text: "Setup", level: 1 }]],
    ["emphasis", "# _Draft_ notes", [{ id: "draft-notes", text: "Draft notes", level: 1 }]],
    ["an entity", "# R&amp;D", [{ id: "rd", text: "R&D", level: 1 }]],
    [
      "code and bold",
      "# The `cli` **flag**",
      [{ id: "the-cli-flag", text: "The cli flag", level: 1 }],
    ],
    [
      "a setext heading before its duplicate",
      "Plain\n=====\n\n# Plain",
      [
        { id: "plain", text: "Plain", level: 1 },
        { id: "plain-1", text: "Plain", level: 1 },
      ],
    ],
  ])("reads id and text past %s", (_, content, entries) => {
    const { result } = renderHook(() => useEntries(content));
    expect(result.current).toEqual(entries);
  });

  it("follows the syntax settings", () => {
    const content = "# [[Note|alias]]";
    const settings = {
      ...DEFAULT_SETTINGS,
      markdown: { ...DEFAULT_SETTINGS.markdown, wikilinks: false },
    };
    const off = renderOutline({ content }, ({ children }) =>
      createElement(
        SettingsContext.Provider,
        { value: { settings } as unknown as SettingsContextValue },
        children,
      ),
    );
    expect(textsOf(off.result.current.entries)).toEqual(["[[Note|alias]]"]);
    expect(textsOf(renderOutline({ content }).result.current.entries)).toEqual(["alias"]);
  });

  it("reads an emoji shortcode as the emoji once its table has loaded", async () => {
    const { result } = renderOutline({ content: "# Launch :rocket: plan" });
    await waitFor(() => {
      expect(result.current.entries).toEqual([
        { id: "launch--plan", text: "Launch 🚀 plan", level: 1 },
      ]);
    });
  });

  it("follows a plugin's syntax as it is registered and unregistered", () => {
    const remarkPlugins = createRegistry<MarkdownPlugin>();
    const { result } = renderOutline({ content: "# Title" }, ({ children }) =>
      createElement(
        PluginsContext.Provider,
        { value: pluginsContextValue({ remarkPlugins }) },
        children,
      ),
    );
    const upperCase: MarkdownPlugin = () => (tree: unknown) => {
      const [heading] = (tree as { children: { children: { value: string }[] }[] }).children;
      heading.children[0].value = "FROM A PLUGIN";
    };

    let unregister = () => {};
    act(() => {
      unregister = remarkPlugins.register(upperCase);
    });
    expect(result.current.entries).toEqual([
      { id: "from-a-plugin", text: "FROM A PLUGIN", level: 1 },
    ]);
    act(() => unregister());
    expect(textsOf(result.current.entries)).toEqual(["Title"]);
  });
});

describe("useTableOfContents as the document changes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(markdownOutline).mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  it.each([false, true])("follows a load and a switch at once (isEditing: %s)", (isEditing) => {
    const { result, rerender } = renderOutline({ content: null, path: "/a.md", isEditing });
    expect(result.current.entries).toEqual([]);
    rerender({ content: "# A", path: "/a.md", isEditing });
    expect(textsOf(result.current.entries)).toEqual(["A"]);
    rerender({ content: "# B", path: "/b.md", isEditing });
    expect(textsOf(result.current.entries)).toEqual(["B"]);
    rerender({ content: null, path: "/b.md", isEditing });
    expect(result.current.entries).toEqual([]);
  });

  it("follows a change to a document that is not being edited at once", () => {
    const { result, rerender } = renderOutline({ content: "# A", path: "/a.md" });
    rerender({ content: "# Reloaded", path: "/a.md" });
    expect(textsOf(result.current.entries)).toEqual(["Reloaded"]);
  });

  it("runs once for a burst of keystrokes, when typing pauses", () => {
    const { result, rerender } = renderOutline({ content: "# A", path: "/a.md", isEditing: true });
    pass(1000);
    expect(markdownOutline).toHaveBeenCalledTimes(1);

    rerender({ content: "# A!", path: "/a.md", isEditing: true });
    pass(200);
    rerender({ content: "# A!!", path: "/a.md", isEditing: true });
    pass(299);
    expect(textsOf(result.current.entries)).toEqual(["A"]);
    expect(markdownOutline).toHaveBeenCalledTimes(1);

    pass(1);
    expect(textsOf(result.current.entries)).toEqual(["A!!"]);
    expect(markdownOutline).toHaveBeenCalledTimes(2);
  });

  it("treats a document emptied and typed into again as being edited", () => {
    const { result, rerender } = renderOutline({ content: "# A", path: "/a.md", isEditing: true });
    rerender({ content: "", path: "/a.md", isEditing: true });
    pass(300);
    expect(result.current.entries).toEqual([]);
    rerender({ content: "# B", path: "/a.md", isEditing: true });
    expect(result.current.entries).toEqual([]);
    pass(300);
    expect(textsOf(result.current.entries)).toEqual(["B"]);
  });

  it("waits longer after a run that took long", () => {
    vi.mocked(markdownOutline).mockImplementationOnce(() => {
      vi.advanceTimersByTime(250);
      return [];
    });
    const { result, rerender } = renderOutline({ content: "# A", path: "/a.md", isEditing: true });
    rerender({ content: "# A!", path: "/a.md", isEditing: true });
    pass(999);
    expect(result.current.entries).toEqual([]);
    pass(1);
    expect(textsOf(result.current.entries)).toEqual(["A!"]);
  });

  it("waits for a pause in typing after the document was renamed", () => {
    const { result, rerender } = renderOutline({ content: "# A", path: "/a.md", isEditing: true });
    rerender({ content: "# A", path: "/b.md", isEditing: true });
    rerender({ content: "# A!", path: "/b.md", isEditing: true });
    expect(textsOf(result.current.entries)).toEqual(["A"]);
    pass(300);
    expect(textsOf(result.current.entries)).toEqual(["A!"]);
  });

  it("catches up at once when editing ends", () => {
    const { result, rerender } = renderOutline({ content: "# A", path: "/a.md", isEditing: true });
    rerender({ content: "# A!", path: "/a.md", isEditing: true });
    rerender({ content: "# A!", path: "/a.md", isEditing: false });
    expect(textsOf(result.current.entries)).toEqual(["A!"]);
  });

  it("drops a pending run when another document takes its place", () => {
    const { result, rerender } = renderOutline({ content: "# A", path: "/a.md", isEditing: true });
    rerender({ content: "# A!", path: "/a.md", isEditing: true });
    rerender({ content: "# B", path: "/b.md", isEditing: true });
    pass(1000);
    expect(textsOf(result.current.entries)).toEqual(["B"]);
  });

  it("ignores a run that fires while another document takes its place", () => {
    const { result, rerender } = renderHook(
      (props: Props) => {
        // Between the commit and the effects that clear the pending run.
        useLayoutEffect(() => {
          if (props.path === "/b.md") vi.advanceTimersByTime(1000);
        }, [props.path]);
        return useTableOfContents(props);
      },
      { initialProps: { content: "# A", path: "/a.md", isEditing: true } },
    );
    rerender({ content: "# A!", path: "/a.md", isEditing: true });
    rerender({ content: "# B", path: "/b.md", isEditing: true });
    expect(textsOf(result.current.entries)).toEqual(["B"]);
  });

  it("reads the headings of the text as it is while a run is pending", () => {
    const { result, rerender } = renderOutline({ content: "# A", path: "/a.md", isEditing: true });
    const { readEntries } = result.current;
    expect(readEntries()).toBe(result.current.entries);
    rerender({ content: "# A!", path: "/a.md", isEditing: true });
    expect(textsOf(result.current.entries)).toEqual(["A"]);
    expect(textsOf(readEntries())).toEqual(["A!"]);
    rerender({ content: null, path: "/b.md", isEditing: true });
    expect(readEntries()).toEqual([]);
  });
});
