import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { useDocumentView } from "@/hooks/useDocumentView";
import { documentBody } from "@/lib/documentBody";
import { prepareContent } from "@/lib/export/prepareContent";
import { registerTranslations } from "@/lib/i18n";
import { CORE_PLUGINS, coreInstalledPlugin } from "@/lib/plugins/corePlugins";
import { registerDocumentView } from "@/lib/plugins/documentViews";
import { createPluginHost, type PluginHost } from "@/lib/plugins/host";
import { markdownMounts, mountMarkdown } from "@/lib/plugins/markdownMounts";
import type { DocumentViewContribution } from "@/lib/plugins/types";
import type { EditorMode } from "@/lib/settings";
import { expectConsole } from "@/test/consoleGuard";
import { preloadCorePlugins } from "@/test/preloadCorePlugins";
import { DocumentViewPane } from "./DocumentViewPane";
import { loadHighlight } from "./markdown/lazyHighlight";
import { MarkdownMounts } from "./plugins/MarkdownMounts";

// The real notebook plugin in the real host, drawn the way a tab draws it.

preloadCorePlugins("notebook");

const PATH = "/p/analysis.ipynb";

function notebook(...sources: string[]): string {
  return JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    cells: sources.map((source) => ({ cell_type: "markdown", source })),
  });
}

let host: PluginHost;
beforeAll(async () => {
  host = createPluginHost(vi.fn(), registerTranslations);
  await loadHighlight();
});
afterEach(() => {
  // The tab goes first, or it would fall back to the source for a moment.
  cleanup();
  host.unloadAll();
  vi.restoreAllMocks();
});

async function turnOn() {
  const core = CORE_PLUGINS.find((entry) => entry.settingsKey === "notebook");
  if (!core) throw new Error("notebook core plugin missing");
  await act(() => host.load(coreInstalledPlugin(core), core.load));
}

/** Renders and lets the highlighter, already loaded, colour the source. */
const open = (tab: ReactNode) => act(async () => render(tab));

interface TabProps {
  content: string;
  mode?: EditorMode;
  searchOpen?: boolean;
  onSearchClose?: () => void;
  initialScrollTop?: number;
  onScrollChange?: (top: number) => void;
}

function Tab({ mode = "view", searchOpen = false, onSearchClose = () => {}, ...rest }: TabProps) {
  const { view } = useDocumentView(PATH);
  return (
    <>
      <DocumentViewPane
        view={view}
        filePath={PATH}
        mode={mode}
        searchOpen={searchOpen}
        onSearchClose={onSearchClose}
        onCommit={() => false}
        {...rest}
      />
      <MarkdownMounts />
    </>
  );
}

describe("a notebook tab with the plugin on", () => {
  it("draws its markdown cells through the app's own pipeline", async () => {
    await turnOn();
    render(<Tab content={notebook("# Hello\n\n**bold** <script>bad()</script>")} />);

    expect(await screen.findByRole("heading", { name: "Hello" })).toBeInTheDocument();
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(document.querySelector(".nb-cell script")).toBeNull();
  });

  it("is the document print and exports read, whole", async () => {
    await turnOn();
    render(<Tab content={notebook("# First", "# Second")} />);
    await screen.findByRole("heading", { name: "Second" });

    expect(documentBody()?.querySelectorAll(".nb-cell")).toHaveLength(2);
    const prepared = await prepareContent({ entries: [], includeToc: false });
    expect(prepared?.bodyClass).toBe("glyph-document-view");
    expect(prepared?.html).toContain("First");
    expect(prepared?.html).toContain("Second");
    // The Word and PDF writers flatten a block inside an inline element.
    expect(prepared?.html).not.toMatch(/<span[^>]*><div/);
  });

  it("shows an error for the cell and the output that fail to render, leaving the others", async () => {
    expectConsole(/Nested more than 160 levels/);
    await turnOn();
    const tooDeep = "<div>".repeat(600);
    const cells = [
      { cell_type: "markdown", source: "# First" },
      { cell_type: "markdown", source: tooDeep },
      {
        cell_type: "code",
        source: "1 + 1",
        outputs: [{ output_type: "display_data", data: { "text/html": tooDeep } }],
      },
      { cell_type: "markdown", source: "# Last" },
    ];
    render(<Tab content={JSON.stringify({ nbformat: 4, nbformat_minor: 5, cells })} />);

    expect(await screen.findByRole("heading", { name: "Last" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "First" })).toBeInTheDocument();
    const message = "Glyph could not display this content.";
    expect(screen.getAllByText(message)).toHaveLength(2);
    await expect(prepareContent({ entries: [], includeToc: false })).rejects.toThrow(message);
  });

  it.each([
    [
      "an output throws",
      // JSON allows half a surrogate pair, which an SVG's data URL cannot hold.
      '{"nbformat":4,"cells":[{"cell_type":"code","source":"1","outputs":[{"output_type":"display_data","data":{"image/svg+xml":"\\ud800"}}]}]}',
    ],
    ["the file is not a notebook", "{"],
  ])(
    "refuses an export while an error stands in for the notebook because %s",
    async (_what, content) => {
      expectConsole(/URI malformed/);
      await turnOn();
      render(<Tab content={content} />);

      const title = await screen.findByText("Couldn't render this notebook");
      expect(title).toBeInTheDocument();
      await expect(prepareContent({ entries: [], includeToc: false })).rejects.toThrow(
        /^Couldn't render this notebook$/,
      );
    },
  );

  it("follows the file on disk without redrawing the cells it left alone", async () => {
    await turnOn();
    const { rerender } = render(<Tab content={notebook("# First", "# Second")} />);
    const first = await screen.findByRole("heading", { name: "First" });

    rerender(<Tab content={notebook("# First", "# Changed")} />);
    expect(await screen.findByRole("heading", { name: "Changed" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Second" })).toBeNull();
    expect(screen.getByRole("heading", { name: "First" })).toBe(first);
  });

  it("finds text across its cells", async () => {
    await turnOn();
    const onSearchClose = vi.fn();
    render(
      <Tab
        content={notebook("needle one", "needle two")}
        searchOpen
        onSearchClose={onSearchClose}
      />,
    );
    await screen.findByText("needle two");

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "needle" } });
    await waitFor(() => expect(document.querySelectorAll("mark.search-highlight")).toHaveLength(2));

    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    expect(onSearchClose).toHaveBeenCalledOnce();
    expect(document.querySelector("mark.search-highlight")).toBeNull();
    expect(screen.getByText("needle two")).toBeInTheDocument();
  });

  it("restores and reports the scroll position", async () => {
    await turnOn();
    const onScrollChange = vi.fn();
    render(<Tab content={notebook("x")} initialScrollTop={120} onScrollChange={onScrollChange} />);
    const scroller = document.querySelector("[data-scroll-container]") as HTMLElement;
    await waitFor(() => expect(scroller.scrollTop).toBe(120));

    onScrollChange.mockClear();
    scroller.scrollTop = 42;
    fireEvent.scroll(scroller);
    expect(onScrollChange).toHaveBeenLastCalledWith(42);
  });

  it("shows the JSON beside the cells in split mode, the cells being the document", async () => {
    await turnOn();
    await open(<Tab content={notebook("# Hello")} mode="split" />);
    await screen.findByRole("heading", { name: "Hello" });

    expect(document.querySelector(".split-view-editor code")?.textContent).toContain("cell_type");
    expect(screen.getByText("Source (read-only)")).toBeInTheDocument();
    expect(documentBody()).toBe(document.querySelector(".split-view-preview .glyph-document-view"));
  });

  it("shows the JSON, with nothing to edit, in edit mode", async () => {
    await turnOn();
    await open(<Tab content={notebook("# Hello")} mode="edit" />);

    expect(screen.getByText(/read-only source view/i)).toBeInTheDocument();
    expect(document.querySelector("code.language-json")?.textContent).toContain("cell_type");
    expect(document.querySelector("textarea, [contenteditable=true]")).toBeNull();
  });
});

describe("a notebook tab as the plugin comes and goes", () => {
  it.each(["view", "split", "edit"] as const)(
    "shows the JSON source in %s mode with the plugin off",
    async (mode) => {
      await open(<Tab content={notebook("# Hello")} mode={mode} />);
      expect(screen.getByText(/read-only source view/i)).toBeInTheDocument();
      expect(document.querySelector("code.language-json")?.textContent).toContain("cell_type");
      expect(document.querySelector("textarea, [contenteditable=true]")).toBeNull();
    },
  );

  it("switches an open tab over, and leaves no cell behind", async () => {
    await open(<Tab content={notebook("# Hello")} />);
    await turnOn();
    expect(await screen.findByRole("heading", { name: "Hello" })).toBeInTheDocument();
    expect(markdownMounts.list()).toHaveLength(1);

    await act(async () => host.unloadAll());
    expect(screen.queryByRole("heading", { name: "Hello" })).toBeNull();
    expect(document.querySelector("code.language-json")?.textContent).toContain("cell_type");
    expect(markdownMounts.list()).toEqual([]);
  });
});

describe("a plugin view that misuses ctx.markdown.mount", () => {
  function register(mount: DocumentViewContribution["mount"]) {
    return registerDocumentView({
      pluginId: "p",
      id: "misuse",
      extensions: ["ipynb"],
      language: "json",
      title: () => "Misuse",
      mount,
    });
  }

  it("closes cleanly when it mounted into the view's own element", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const remove = register((el, _doc, registerCleanup) =>
      registerCleanup(mountMarkdown({ el, markdown: "# Direct" })),
    );
    await open(<Tab content={notebook("x")} />);
    expect(screen.getByRole("heading", { name: "Direct" })).toBeInTheDocument();

    await act(async () => remove());
    expect(screen.queryByRole("heading", { name: "Direct" })).toBeNull();
    expect(screen.getByText(/read-only source view/i)).toBeInTheDocument();
    expect(error).not.toHaveBeenCalled();
  });

  it("keeps the window and the other mounts when it empties an element first", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const other = document.createElement("div");
    document.body.append(other);
    const removeOther = mountMarkdown({ el: other, markdown: "# Other" });
    const remove = register((el, _doc, registerCleanup) => {
      const child = document.createElement("div");
      el.append(child);
      const dispose = mountMarkdown({ el: child, markdown: "# Emptied" });
      registerCleanup(() => {
        child.replaceChildren();
        dispose();
      });
    });
    try {
      await open(<Tab content={notebook("x")} />);
      await act(async () => remove());
      expect(screen.getByText(/read-only source view/i)).toBeInTheDocument();
      expect(screen.getAllByRole("heading", { name: "Other" })).toHaveLength(1);
    } finally {
      act(() => removeOther());
      other.remove();
    }
  });
});

describe("a plugin view that throws in mount()", () => {
  it("leaves the source on screen and runs the cleanup it had registered", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const cleanup = vi.fn();
    const remove = registerDocumentView({
      pluginId: "p",
      id: "broken",
      extensions: ["ipynb"],
      language: "json",
      title: () => "Broken",
      mount: (el, _doc, registerCleanup) => {
        registerCleanup(cleanup);
        el.textContent = "half drawn";
        throw new Error("plugin bug");
      },
    });
    try {
      await open(<Tab content={notebook("# Hello")} />);
      expect(screen.getByText(/read-only source view/i)).toBeInTheDocument();
      expect(screen.queryByText("half drawn")).toBeNull();
      expect(cleanup).toHaveBeenCalledOnce();
      expect(error).toHaveBeenCalledWith(
        "Plugin document view p/broken threw in mount():",
        expect.any(Error),
      );
    } finally {
      act(() => remove());
    }
  });
});
