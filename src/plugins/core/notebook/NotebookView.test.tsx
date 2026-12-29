import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ViewedDocument } from "@/lib/plugins/types";
import en from "./locales/en.json";
import { NotebookView } from "./NotebookView";
import type { NotebookHost } from "./notebookContext";

function notebook(cells: unknown[], metadata?: unknown): string {
  return JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata, cells });
}

/** The host's document and markdown mount in miniature: the mount shows its source. */
function setUp(initial: string, mount?: NotebookHost["mountMarkdown"]) {
  let text = initial;
  const listeners = new Set<() => void>();
  const languageListeners = new Set<() => void>();
  let language = "";
  const doc: ViewedDocument = {
    path: "/p/analysis.ipynb",
    getText: () => text,
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getMode: () => "view",
    onModeChange: () => () => {},
    commit: () => false,
  };
  const dispose = vi.fn();
  const onDrawn = vi.fn();
  const mountMarkdown = vi.fn((el: HTMLElement, markdown: string) => {
    el.textContent = markdown;
    return dispose;
  });
  const view = render(
    <NotebookView
      doc={doc}
      t={(key) => language + en[key as keyof typeof en]}
      i18n={{
        onLanguageChange: (listener) => {
          languageListeners.add(listener);
          return () => languageListeners.delete(listener);
        },
      }}
      mountMarkdown={mount ?? mountMarkdown}
      onDrawn={onDrawn}
    />,
  );
  const setText = (next: string) =>
    act(() => {
      text = next;
      for (const listener of listeners) listener();
    });
  const setLanguage = (next: string) =>
    act(() => {
      language = next;
      for (const listener of languageListeners) listener();
    });
  return { ...view, onDrawn, mountMarkdown, dispose, setText, setLanguage };
}

afterEach(() => vi.restoreAllMocks());

describe("NotebookView", () => {
  it("hands a markdown cell to the app, with the notebook's path for its images", () => {
    const { container, mountMarkdown } = setUp(
      notebook([{ cell_type: "markdown", source: "# Hello" }]),
    );
    const cell = container.querySelector(".nb-cell-markdown.markdown-body");
    expect(mountMarkdown).toHaveBeenCalledExactlyOnceWith(cell, "# Hello", {
      filePath: "/p/analysis.ipynb",
    });
  });

  it("fences a code cell in the kernel's language and shows its In/Out prompts", () => {
    const { container, mountMarkdown } = setUp(
      notebook(
        [
          {
            cell_type: "code",
            execution_count: 5,
            source: "1 + 1",
            outputs: [
              { output_type: "execute_result", execution_count: 5, data: { "text/plain": "2" } },
            ],
          },
        ],
        { language_info: { name: "julia" } },
      ),
    );
    expect(mountMarkdown.mock.calls[0][1]).toBe("```julia\n1 + 1\n```");
    expect(container.querySelector(".nb-prompt-in")?.textContent).toBe("In [5]:");
    expect(container.querySelector(".nb-prompt-out")?.textContent).toBe("Out [5]:");
  });

  it("renders a raw cell verbatim", () => {
    const { container } = setUp(notebook([{ cell_type: "raw", source: "raw <not> parsed" }]));
    expect(container.querySelector(".nb-raw")?.textContent).toBe("raw <not> parsed");
  });

  it("renders an empty-state message when there are no cells", () => {
    setUp(notebook([]));
    expect(screen.getByText("This notebook has no cells.")).toBeInTheDocument();
  });

  it("renders an error state for invalid notebook JSON, and recovers with the file", () => {
    const { setText, container } = setUp("{not valid");
    expect(screen.getByText("Couldn't render this notebook")).toBeInTheDocument();
    setText(notebook([{ cell_type: "raw", source: "fixed" }]));
    expect(screen.queryByText("Couldn't render this notebook")).toBeNull();
    expect(container.querySelector(".nb-raw")?.textContent).toBe("fixed");
  });

  it("colourises ANSI in stream output", () => {
    const { container } = setUp(
      notebook([
        {
          cell_type: "code",
          source: "print('x')",
          outputs: [{ output_type: "stream", name: "stdout", text: "\x1b[32mgreen\x1b[0m" }],
        },
      ]),
    );
    expect(container.querySelector(".ansi-fg-green")?.textContent).toBe("green");
  });

  it("renders a code cell with mixed outputs and a cleared execution count", () => {
    // Exercises the output-keyer's stream/error/data arms in one cell, plus the
    // `In [ ]:` prompt when execution_count is null.
    const { container } = setUp(
      notebook([
        {
          cell_type: "code",
          execution_count: null,
          source: "work()",
          outputs: [
            { output_type: "stream", name: "stdout", text: "log\n" },
            { output_type: "error", ename: "E", evalue: "v", traceback: ["E: v"] },
            { output_type: "execute_result", data: { "text/plain": "result" } },
          ],
        },
      ]),
    );
    expect(container.querySelector(".nb-prompt-in")?.textContent).toBe("In [ ]:");
    expect(container.querySelectorAll(".nb-output-row").length).toBe(3);
  });

  it("mounts again only the cells a change on disk touched", () => {
    const cells = (second: string) =>
      notebook([
        { cell_type: "markdown", source: "one" },
        { cell_type: "markdown", source: second },
      ]);
    const { mountMarkdown, dispose, setText } = setUp(cells("two"));
    mountMarkdown.mockClear();
    setText(cells("changed"));
    expect(mountMarkdown.mock.calls.map(([, markdown]) => markdown)).toEqual(["changed"]);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("releases every markdown mount when it goes", () => {
    const { dispose, unmount } = setUp(
      notebook([
        { cell_type: "markdown", source: "one" },
        { cell_type: "code", source: "two", outputs: [] },
      ]),
    );
    unmount();
    expect(dispose).toHaveBeenCalledTimes(2);
  });

  it("says once that its cells are drawn, a broken file included", () => {
    const { onDrawn, setText } = setUp("{not valid");
    setText(notebook([]));
    expect(onDrawn).toHaveBeenCalledOnce();
  });

  it("shows the error state, and still says it is drawn, when a cell throws", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const throwing = vi.fn<NotebookHost["mountMarkdown"]>(() => {
      throw new Error("mount refused");
    });
    const view = setUp(notebook([{ cell_type: "markdown", source: "x" }]), throwing);
    expect(screen.getByText("Couldn't render this notebook")).toBeInTheDocument();
    expect(screen.getByText("mount refused")).toBeInTheDocument();
    expect(view.onDrawn).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalled();

    // The fixed file renders again.
    throwing.mockImplementation(() => () => {});
    view.setText(notebook([{ cell_type: "raw", source: "fixed" }]));
    expect(view.container.querySelector(".nb-raw")?.textContent).toBe("fixed");
  });

  it("shows what was thrown when a cell throws something other than an Error", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setUp(notebook([{ cell_type: "markdown", source: "x" }]), () => {
      throw "mount refused";
    });
    expect(screen.getByText("mount refused")).toBeInTheDocument();
  });

  it("follows the app's language", () => {
    const { setLanguage } = setUp(notebook([]));
    setLanguage("de: ");
    expect(screen.getByText("de: This notebook has no cells.")).toBeInTheDocument();
  });
});
