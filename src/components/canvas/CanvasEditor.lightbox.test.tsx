import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CanvasEditor } from "@/components/canvas/CanvasEditor";
import { lastData, nodesOf } from "@/test/fixtures/canvas";

// Loaded on demand in the app, which lazyLightbox.test.tsx covers.
vi.mock("@/components/markdown/lazyLightbox", () => import("@/components/markdown/Lightbox"));

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ isFullscreen: () => Promise.resolve(false) }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(undefined)) }));

const tableCard = JSON.stringify({
  nodes: [
    {
      id: "t",
      type: "text",
      x: 0,
      y: 0,
      width: 400,
      height: 200,
      text: "| A | B |\n| --- | --- |\n| one | two |",
    },
  ],
  edges: [],
});

// React bubbles the lightbox's presses to the card that rendered it, and the
// board hears Delete on the document: neither may edit the board behind it.
describe("CanvasEditor with a card's content in the lightbox", () => {
  it("keeps the lightbox's presses and keys off the board", () => {
    const onChange = vi.fn();
    const { container } = render(<CanvasEditor content={tableCard} onChange={onChange} />);
    const expand = within(nodesOf(container)[0] as HTMLElement).getByRole("button", {
      name: "Expand table",
    });
    // Pressing the button selects the card, so Delete would remove it.
    fireEvent.pointerDown(expand, { button: 0 });
    fireEvent.pointerUp(expand, { button: 0 });
    fireEvent.click(expand);

    const dialog = screen.getByRole("dialog", { name: "Table viewer" });
    const cell = within(dialog).getByRole("cell", { name: "one" });
    fireEvent.pointerDown(cell, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(cell, { clientX: 200, clientY: 120 });
    fireEvent.pointerUp(cell, { clientX: 200, clientY: 120 });
    fireEvent.doubleClick(cell);
    fireEvent.contextMenu(cell);
    fireEvent.keyDown(cell, { key: "Delete" });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Table viewer" })).toBeInTheDocument();
  });

  // Clicking an image focuses nothing, so the key reaches the board from <body>.
  it("keeps Delete off the board while an image's lightbox is open, then hands it back", () => {
    const onChange = vi.fn();
    const imageCard = JSON.stringify({
      nodes: [
        {
          id: "i",
          type: "text",
          x: 0,
          y: 0,
          width: 400,
          height: 200,
          text: "![Chart](https://example.com/chart.png)",
        },
      ],
      edges: [],
    });
    const { container } = render(<CanvasEditor content={imageCard} onChange={onChange} />);
    const image = within(nodesOf(container)[0] as HTMLElement).getByRole("img", { name: "Chart" });
    fireEvent.pointerDown(image, { button: 0 });
    fireEvent.pointerUp(image, { button: 0 });
    fireEvent.click(image);
    const dialog = screen.getByRole("dialog", { name: "Image: Chart" });
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(onChange).not.toHaveBeenCalled();
    expect(nodesOf(container)).toHaveLength(1);

    // Closing it is a press in the dialog, not one that leaves the board.
    const close = within(dialog).getByRole("button", { name: "Close (Esc)" });
    fireEvent.pointerDown(close, { button: 0 });
    fireEvent.click(close);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(lastData(onChange).nodes).toHaveLength(0);
  });
});
