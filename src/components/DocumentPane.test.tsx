import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTabsContext } from "@/contexts/TabsContext";
import { refuseRenderError } from "@/lib/export/refuseRenderError";
import { exportableRoot } from "@/lib/export/renderReady";
import { expectConsole } from "@/test/consoleGuard";
import { DocumentPane } from "./DocumentPane";

const pane = vi.hoisted(() => ({ throws: true }));

vi.mock("@/contexts/TabsContext", () => ({ useTabsContext: vi.fn() }));
vi.mock("./TabContent", () => ({
  TabContent: () => {
    if (pane.throws) throw new Error("pane exploded");
    return <div>content</div>;
  },
}));

const MESSAGE = "Glyph could not display this content.";
const board = { path: "/w/a.canvas", mode: "view", content: "{", editContent: null };

function show(tabId: string, file: object) {
  vi.mocked(useTabsContext).mockReturnValue({ activeTabId: tabId, activeFile: file } as never);
  return <DocumentPane {...({} as Parameters<typeof DocumentPane>[0])} />;
}

beforeEach(() => {
  pane.throws = true;
  expectConsole(/pane exploded/);
});

describe("DocumentPane", () => {
  it.each([
    ["another tab", "2", board],
    ["another mode", "1", { ...board, mode: "edit" }],
    ["the file changing on disk", "1", { ...board, content: "{}" }],
    ["an edit", "1", { ...board, editContent: "{}" }],
    ["a rename", "1", { ...board, path: "/w/b.canvas" }],
  ])("tries a pane that threw again after %s", (_what, tabId, file) => {
    const { rerender } = render(show("1", board));
    pane.throws = false;
    rerender(show("1", { ...board }));
    expect(screen.getByRole("alert")).toHaveTextContent(MESSAGE);

    rerender(show(tabId, file));
    expect(screen.getByText("content")).toBeInTheDocument();
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
  });

  it("shows an error an export finds and refuses with", () => {
    render(show("1", board));
    expect(() => refuseRenderError(exportableRoot()!)).toThrow(MESSAGE);
  });
});
