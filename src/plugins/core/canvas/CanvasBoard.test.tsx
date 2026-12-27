import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ViewedDocument } from "@/lib/plugins/types";
import { expectConsole } from "@/test/consoleGuard";
import { CanvasBoard } from "./CanvasBoard";
import { t } from "./testHost";

vi.mock("./CanvasEdges", () => ({
  CanvasEdges: ({ edges }: { edges: { label?: string }[] }) => {
    if (edges[0]?.label === "boom") throw new Error("edge exploded");
    return <div>edges</div>;
  },
}));

afterEach(cleanup);

const board = (label: string) =>
  JSON.stringify({
    nodes: ["a", "b"].map((id) => ({ id, type: "group", x: 0, y: 0, width: 10, height: 10 })),
    edges: [{ id: "e", fromNode: "a", toNode: "b", label }],
  });

function openDoc(text: string, mode: "view" | "edit") {
  const listeners = new Set<() => void>();
  const listen = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const commit = vi.fn(() => true);
  const doc: ViewedDocument = {
    path: "/ws/a.canvas",
    getText: () => text,
    onChange: listen,
    getMode: () => mode,
    onModeChange: listen,
    commit,
  };
  const change = (next: string, nextMode = mode) =>
    act(() => {
      text = next;
      mode = nextMode;
      for (const listener of listeners) listener();
    });
  return { doc, change, commit };
}

function renderBoard(doc: ViewedDocument, onDrawn = vi.fn()) {
  const services = {
    t,
    mountMarkdown: vi.fn(() => () => {}),
    imageUrl: vi.fn(async () => null),
    openFile: vi.fn(),
    openExternal: vi.fn(),
    showContextMenu: vi.fn(() => () => {}),
    openEdits: new Set<() => void>(),
  };
  return render(
    <CanvasBoard
      doc={doc}
      services={services}
      i18n={{ onLanguageChange: () => () => {} }}
      workspace={{ getRoot: () => "/ws", onChange: () => () => {} }}
      onDrawn={onDrawn}
    />,
  );
}

describe("a board that throws while drawing", () => {
  it.each(["view", "edit"] as const)("says so in %s mode, and draws again once it can", (mode) => {
    expectConsole(/edge exploded|CanvasEdges/);
    const { doc, change } = openDoc(board("boom"), mode);
    const onDrawn = vi.fn();
    const { container } = renderBoard(doc, onDrawn);
    expect(screen.getByRole("alert")).toHaveTextContent("edge exploded");
    // An export refuses on this mark instead of waiting for a board.
    expect(container.querySelector("[data-render-error]")).not.toBeNull();
    expect(onDrawn).toHaveBeenCalled();

    change(board("fine"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("edges")).toBeInTheDocument();
  });
});

it("keeps a new file from an edit to the old board, and gives the text back", () => {
  const { doc, change, commit } = openDoc(board("old"), "edit");
  const { container } = renderBoard(doc);
  fireEvent.doubleClick(container.querySelector(".glyph-canvas-node") as Element);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "typed" } });
  change(board("new"), "view");
  expect(commit).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("typed");
});
