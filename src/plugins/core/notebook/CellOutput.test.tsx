import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CellOutput } from "./CellOutput";
import en from "./locales/en.json";
import { NotebookContext, type NotebookHost } from "./notebookContext";
import type { NotebookOutput } from "./types";

const host: NotebookHost = {
  t: (key) => en[key as keyof typeof en],
  mountMarkdown: vi.fn((el: HTMLElement, markdown: string) => {
    el.textContent = markdown;
    return () => {};
  }),
};

function renderOutput(output: NotebookOutput) {
  return render(
    <NotebookContext.Provider value={host}>
      <CellOutput output={output} />
    </NotebookContext.Provider>,
  );
}

describe("CellOutput", () => {
  it("renders stream text", () => {
    const out: NotebookOutput = { kind: "stream", name: "stdout", text: "hello\n" };
    const { container } = renderOutput(out);
    expect(container.querySelector("pre")?.textContent).toBe("hello\n");
  });

  it("marks stderr streams with the stderr class", () => {
    const out: NotebookOutput = { kind: "stream", name: "stderr", text: "oops" };
    const { container } = renderOutput(out);
    expect(container.querySelector(".nb-output-stderr")).toBeTruthy();
  });

  it("renders a base64 PNG image output", () => {
    const out: NotebookOutput = {
      kind: "data",
      executionCount: 1,
      data: { "image/png": "AAAA" },
    };
    const { container } = renderOutput(out);
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
  });

  it("prefers an image over text when both are present", () => {
    const out: NotebookOutput = {
      kind: "data",
      executionCount: 1,
      data: { "image/png": "AAAA", "text/plain": "<Figure>" },
    };
    const { container } = renderOutput(out);
    expect(container.querySelector("img")).toBeTruthy();
    expect(container.textContent).not.toContain("<Figure>");
  });

  it("renders an error traceback as preformatted text", () => {
    const out: NotebookOutput = {
      kind: "error",
      ename: "ValueError",
      evalue: "bad",
      traceback: ["line 1", "ValueError: bad"],
    };
    const { container } = renderOutput(out);
    expect(container.querySelector(".nb-output-error")?.textContent).toContain("ValueError: bad");
  });

  it("falls back to ename: evalue when the traceback is empty", () => {
    const out: NotebookOutput = {
      kind: "error",
      ename: "KeyError",
      evalue: "'missing'",
      traceback: [],
    };
    const { container } = renderOutput(out);
    expect(container.querySelector(".nb-output-error")?.textContent).toBe("KeyError: 'missing'");
  });

  it("shows a placeholder for unsupported interactive output", () => {
    const out: NotebookOutput = {
      kind: "data",
      executionCount: null,
      data: { "application/vnd.plotly.v1+json": "{}" },
    };
    renderOutput(out);
    expect(screen.getByText(/not supported yet/i)).toBeInTheDocument();
  });

  it("renders plain text output", () => {
    const out: NotebookOutput = {
      kind: "data",
      executionCount: 2,
      data: { "text/plain": "42" },
    };
    const { container } = renderOutput(out);
    expect(container.textContent).toContain("42");
  });

  it("renders an SVG image output via a data URL", () => {
    const out: NotebookOutput = {
      kind: "data",
      executionCount: null,
      data: { "image/svg+xml": "<svg></svg>" },
    };
    const { container } = renderOutput(out);
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toContain("data:image/svg+xml;utf8,");
    expect(img?.getAttribute("src")).toContain(encodeURIComponent("<svg></svg>"));
  });

  it("hands HTML output to the app, which sanitizes it", () => {
    const out: NotebookOutput = {
      kind: "data",
      executionCount: 1,
      data: { "text/html": "<strong>bold</strong>" },
    };
    const { container } = renderOutput(out);
    expect(container.querySelector(".nb-output-html.markdown-body")?.textContent).toBe(
      "<strong>bold</strong>",
    );
    expect(container.querySelector("strong")).toBeNull();
  });

  it("renders markdown output through the markdown pipeline", () => {
    const out: NotebookOutput = {
      kind: "data",
      executionCount: 1,
      data: { "text/markdown": "# heading" },
    };
    const { container } = renderOutput(out);
    expect(container.querySelector(".nb-output-markdown.markdown-body")?.textContent).toBe(
      "# heading",
    );
  });

  it("shows a generic placeholder for an unsupported non-interactive type", () => {
    const out: NotebookOutput = {
      kind: "data",
      executionCount: null,
      data: { "application/json": "{}" },
    };
    renderOutput(out);
    expect(screen.getByText(/unsupported output/i)).toBeInTheDocument();
  });
});
