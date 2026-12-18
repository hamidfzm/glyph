import { invoke } from "@tauri-apps/api/core";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pickSave } from "@/lib/pickers";
import type { PrintSettings } from "@/lib/settings";
import { deferred } from "@/test/deferred";
import { useWithExportNotice } from "@/test/exportNoticeHarness";
import { AI_REPLY_HTML } from "@/test/fixtures/aiReply";
import { mountDocumentBody } from "@/test/mountDocumentBody";
import { useExport } from "./useExport";
import type { ExportNoticeActions } from "./useExportNotice";

vi.mock("@/lib/pickers", () => ({
  pickSave: vi.fn(),
}));

import type { TocEntry } from "./useTableOfContents";

// Canvas export sources are mocked so the tests control the produced output.
const buildBoardMock = vi.fn();
const buildDocumentMock = vi.fn();
const buildModelMock = vi.fn();
const buildCanvasPdfMock = vi.fn();
vi.mock("@/lib/canvas/exportDoc", () => ({
  buildCanvasBoardHtml: (...args: unknown[]) => buildBoardMock(...args),
  buildCanvasDocumentHtml: (...args: unknown[]) => buildDocumentMock(...args),
}));
vi.mock("@/lib/canvas/exportModel", () => ({
  buildCanvasBoardModel: (...args: unknown[]) => buildModelMock(...args),
}));
vi.mock("@/lib/export/canvasPdf", () => ({
  buildCanvasPdf: (...args: unknown[]) => buildCanvasPdfMock(...args),
}));
vi.mock("@/lib/export/pdfFonts", () => import("@/test/robotoVfs"));

const PRINT: PrintSettings = {
  pageBreakLevel: "none",
  includeToc: false,
  includeBackground: false,
  epubMediaLimit: "10" as const,
};
const ENTRIES: TocEntry[] = [{ id: "intro", text: "Intro", level: 1 }];

type DocumentOptions = Omit<Parameters<typeof useExport>[0], keyof ExportNoticeActions>;

function renderExport(over: Partial<DocumentOptions> = {}) {
  const options = {
    readEntries: () => ENTRIES,
    settings: PRINT,
    filePath: "/docs/note.md",
    content: "# Intro",
    ...over,
  };
  return renderHook(() => useWithExportNotice((actions) => useExport({ ...options, ...actions })));
}

function setBody(): void {
  mountDocumentBody("<h1>Intro</h1>");
}

function setCanvas(): void {
  const board = document.createElement("div");
  board.className = "glyph-canvas";
  document.body.appendChild(board);
}

beforeEach(() => {
  vi.mocked(invoke).mockReset().mockResolvedValue(undefined);
  vi.mocked(pickSave).mockReset();
  buildBoardMock.mockReset().mockResolvedValue('<div class="glyph-canvas-export">board</div>');
  buildDocumentMock.mockReset().mockResolvedValue("<section><h1>Card</h1></section>");
  buildModelMock
    .mockReset()
    .mockResolvedValue({ width: 10, height: 10, cards: [], edgesSvg: "<svg/>" });
  buildCanvasPdfMock.mockReset().mockResolvedValue(new Uint8Array([1, 2, 3]));
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useExport", () => {
  it("does nothing when there is no rendered body", async () => {
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportHtml();
    });
    expect(pickSave).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("does nothing in edit mode, where the only markdown body is an AI reply", async () => {
    document.body.innerHTML = `<div class="cm-editor"></div>${AI_REPLY_HTML}`;
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportHtml();
    });
    expect(pickSave).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("exports the document when an AI reply is rendered ahead of it", async () => {
    document.body.innerHTML = AI_REPLY_HTML;
    setBody();
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportHtml();
    });
    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "write_file");
    const content = (call![1] as { content: string }).content;
    expect(content).toContain("<h1>Intro</h1>");
    expect(content).not.toContain("AI reply");
  });

  it("reads the headings when it writes, not when the dialog opened", async () => {
    setBody();
    let entries = ENTRIES;
    vi.mocked(pickSave).mockImplementation(async () => {
      entries = [{ id: "typed-since", text: "Typed since", level: 1 }];
      return "/out.html";
    });
    const { result } = renderExport({
      readEntries: () => entries,
      settings: { ...PRINT, includeToc: true },
    });
    await act(async () => {
      await result.current.exportHtml();
    });
    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "write_file");
    const content = (call![1] as { content: string }).content;
    expect(content).toContain('href="#typed-since"');
    expect(content).not.toContain('href="#intro"');
  });

  it("writes HTML via write_file with the source-derived filename", async () => {
    setBody();
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportHtml();
    });

    expect(pickSave).toHaveBeenCalledWith("note.html", expect.any(String), ["html"]);
    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "write_file");
    expect(call).toBeTruthy();
    expect((call![1] as { content: string }).content).toContain(
      '<div class="markdown-body" dir="auto">',
    );
    expect(result.current.notice).toBeNull();
  });

  it("writes nothing and says nothing when the save dialog is cancelled", async () => {
    setBody();
    vi.mocked(pickSave).mockResolvedValue(null);
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportHtml();
    });
    expect(invoke).not.toHaveBeenCalled();
    expect(result.current.notice).toBeNull();
  });

  it("writes EPUB bytes via write_binary_file", async () => {
    setBody();
    vi.mocked(pickSave).mockResolvedValue("/out.epub");
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportEpub();
    });

    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "write_binary_file");
    expect(call).toBeTruthy();
    // Bytes are sent as a plain number array so Rust's Vec<u8> can deserialize.
    const contents = (call![1] as { contents: number[] }).contents;
    expect(Array.isArray(contents)).toBe(true);
    expect(contents.length).toBeGreaterThan(0);
  });

  it("writes DOCX bytes via write_binary_file", async () => {
    setBody();
    vi.mocked(pickSave).mockResolvedValue("/out.docx");
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportDocx();
    });

    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "write_binary_file");
    expect(call).toBeTruthy();
    expect((call![1] as { contents: Uint8Array }).contents.length).toBeGreaterThan(0);
  });

  it("writes PDF bytes via write_binary_file (no print dialog)", async () => {
    setBody();
    vi.mocked(pickSave).mockResolvedValue("/out.pdf");
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportPdf();
    });

    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "write_binary_file");
    expect(call).toBeTruthy();
    expect((call![1] as { contents: Uint8Array }).contents.length).toBeGreaterThan(0);
    // It must not fall back to the print path.
    expect(vi.mocked(invoke).mock.calls.some((c) => c[0] === "print_document")).toBe(false);
  });

  it("aborts without writing if the document is closed during the save dialog", async () => {
    setBody();
    // The file is closed (body removed) while the native dialog is open.
    vi.mocked(pickSave).mockImplementation(async () => {
      document.body.innerHTML = "";
      return "/out.html";
    });
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportHtml();
    });
    expect(pickSave).toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("reports a failed write with its reason, and logs it", async () => {
    setBody();
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    vi.mocked(invoke).mockRejectedValue(new Error("disk full"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportHtml();
    });
    expect(result.current.notice).toEqual({ kind: "failed", reason: "disk full" });
    expect(result.current.exporting).toBeNull();
    expect(spy).toHaveBeenCalledWith("Failed to export html:", expect.any(Error));
    spy.mockRestore();
  });

  // Raw HTML in a note can carry the board's class names; the file decides.
  it("exports a note as a document even when its DOM carries the board's class", async () => {
    setBody();
    setCanvas();
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportHtml();
    });

    expect(buildBoardMock).not.toHaveBeenCalled();
    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "write_file");
    expect(call).toBeTruthy();
  });

  it("exports a canvas tab as a spatial vector HTML page", async () => {
    setCanvas();
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const { result } = renderExport({ filePath: "/docs/board.canvas" });
    await act(async () => {
      await result.current.exportHtml();
    });

    expect(pickSave).toHaveBeenCalledWith("board.html", "HTML", ["html"]);
    expect(buildBoardMock).toHaveBeenCalled();
    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "write_file");
    expect(call).toBeTruthy();
    const content = (call![1] as { content: string }).content;
    expect(content).toContain("glyph-canvas-export");
    expect(content).toContain('class="glyph-canvas-page"');
  });

  it("exports a canvas tab to PDF as the spatial vector board", async () => {
    setCanvas();
    vi.mocked(pickSave).mockResolvedValue("/out.pdf");
    const { result } = renderExport({ filePath: "/docs/board.canvas" });
    await act(async () => {
      await result.current.exportPdf();
    });

    expect(pickSave).toHaveBeenCalledWith("board.pdf", "PDF", ["pdf"]);
    expect(buildModelMock).toHaveBeenCalled();
    expect(buildCanvasPdfMock).toHaveBeenCalledWith(
      expect.objectContaining({ edgesSvg: "<svg/>" }),
      expect.objectContaining({ title: expect.any(String) }),
    );
    // The linearised document path belongs to DOCX/EPUB, not PDF.
    expect(buildDocumentMock).not.toHaveBeenCalled();
    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "write_binary_file");
    expect(call).toBeTruthy();
    expect((call![1] as { contents: number[] }).contents).toEqual([1, 2, 3]);
  });

  it("skips the PDF write when the board model is empty", async () => {
    setCanvas();
    vi.mocked(pickSave).mockResolvedValue("/out.pdf");
    buildModelMock.mockResolvedValue(null);
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportPdf();
    });
    expect(invoke).not.toHaveBeenCalled();
    expect(result.current.exporting).toBeNull();
  });

  it("exports a canvas tab to EPUB and DOCX from the linearised document", async () => {
    setCanvas();
    vi.mocked(pickSave).mockResolvedValue("/out.epub");
    const { result } = renderExport({ filePath: "/docs/board.canvas" });
    await act(async () => {
      await result.current.exportEpub();
    });
    expect(vi.mocked(invoke).mock.calls.filter((c) => c[0] === "write_binary_file")).toHaveLength(
      1,
    );

    vi.mocked(invoke).mockClear();
    vi.mocked(pickSave).mockResolvedValue("/out.docx");
    await act(async () => {
      await result.current.exportDocx();
    });
    expect(vi.mocked(invoke).mock.calls.filter((c) => c[0] === "write_binary_file")).toHaveLength(
      1,
    );
    // Diagrams are light in a book; DOCX has none to draw.
    expect(buildDocumentMock.mock.calls).toEqual([[["light"]], [[]]]);
  });

  it("does not write when the canvas save dialog is cancelled", async () => {
    setCanvas();
    vi.mocked(pickSave).mockResolvedValue(null);
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportPdf();
    });
    expect(buildDocumentMock).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("skips the write when the board yields no exportable content", async () => {
    setCanvas();
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    buildBoardMock.mockResolvedValue(null);
    buildDocumentMock.mockResolvedValue(null);
    const { result } = renderExport();
    await act(async () => {
      await result.current.exportHtml();
    });
    await act(async () => {
      await result.current.exportEpub();
    });
    expect(invoke).not.toHaveBeenCalled();
    expect(result.current.exporting).toBeNull();
  });

  it("reports a canvas export that fails to render", async () => {
    setCanvas();
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    buildBoardMock.mockRejectedValue(new Error("render failed"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderExport({ filePath: "/docs/board.canvas" });
    await act(async () => {
      await result.current.exportHtml();
    });
    expect(result.current.notice).toEqual({ kind: "failed", reason: "render failed" });
    expect(spy).toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
    expect(result.current.exporting).toBeNull();
    spy.mockRestore();
  });

  it("flags the chosen format while a canvas write is in flight", async () => {
    setCanvas();
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const write = deferred();
    vi.mocked(invoke).mockReturnValue(write.promise);

    const { result } = renderExport({ filePath: "/docs/board.canvas" });
    expect(result.current.exporting).toBeNull();

    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.exportHtml();
    });
    expect(result.current.exporting).toBe("html");

    await act(async () => {
      write.resolve();
      await pending;
    });
    expect(result.current.exporting).toBeNull();
  });

  it("flags the active format while writing and clears it when done", async () => {
    setBody();
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const write = deferred();
    vi.mocked(invoke).mockReturnValue(write.promise);

    const { result } = renderExport();
    expect(result.current.exporting).toBeNull();

    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.exportHtml();
    });
    // After the (mocked) dialog and content prep, the write is in flight.
    expect(result.current.exporting).toBe("html");

    await act(async () => {
      write.resolve();
      await pending;
    });
    expect(result.current.exporting).toBeNull();
  });
});
