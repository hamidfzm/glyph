import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppSurfaces, appServices } from "@/test/appServices";
import { CanvasViewer } from "./CanvasViewer";
import { boardRenderer } from "./testHost";
import { saveViewport } from "./viewportStore";

const render = boardRenderer(appServices, AppSurfaces);

const canvas = (over: object) => JSON.stringify({ nodes: [], edges: [], ...over });
const stageOf = (c: HTMLElement) => c.querySelector(".glyph-canvas-stage") as Element;

describe("CanvasViewer", () => {
  it("renders a text node's markdown", () => {
    const content = canvas({
      nodes: [{ id: "a", type: "text", x: 0, y: 0, width: 200, height: 80, text: "# Hello" }],
    });
    render(<CanvasViewer content={content} onChange={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Hello" })).toBeInTheDocument();
  });

  it("renders a link node showing its url", () => {
    const content = canvas({
      nodes: [
        { id: "l", type: "link", x: 0, y: 0, width: 200, height: 80, url: "https://glyph.dev" },
      ],
    });
    render(<CanvasViewer content={content} onChange={vi.fn()} />);
    expect(screen.getByText("https://glyph.dev")).toBeInTheDocument();
  });

  it("shows an error state for invalid canvas JSON", () => {
    render(<CanvasViewer content="{ not json" onChange={vi.fn()} />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("renders zoom controls and responds to clicks", () => {
    const { container } = render(<CanvasViewer content={canvas({})} onChange={vi.fn()} />);
    expect(screen.getByLabelText("Zoom in")).toBeInTheDocument();
    expect(screen.getByLabelText("Fit to content")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Zoom in"));
    fireEvent.click(screen.getByLabelText("Zoom out"));
    fireEvent.click(screen.getByLabelText("Fit to content"));
    expect(container.querySelector(".glyph-canvas-stage")).toBeTruthy();
  });

  it("renders a group node and an image file node", async () => {
    const content = canvas({
      nodes: [
        {
          id: "g",
          type: "group",
          x: -10,
          y: -10,
          width: 400,
          height: 300,
          label: "Area",
          color: "2",
        },
        { id: "f", type: "file", x: 0, y: 0, width: 120, height: 120, file: "pic.png" },
      ],
    });
    const { container } = render(<CanvasViewer content={content} onChange={vi.fn()} />);
    expect(screen.getByText("Area")).toBeInTheDocument();
    expect(container.querySelector(".glyph-canvas-group")).toBeTruthy();
    expect(await screen.findByRole("img", { name: "pic.png" })).toHaveClass(
      "glyph-canvas-node-image",
    );
  });

  it("opens a non-image file node inside the workspace", async () => {
    const content = canvas({
      nodes: [{ id: "f", type: "file", x: 0, y: 0, width: 200, height: 80, file: "notes/todo.md" }],
    });
    render(<CanvasViewer content={content} onChange={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "todo.md" }));
    expect(appServices.openFile).toHaveBeenCalledWith("boards/notes/todo.md");
  });

  it("pans the board on background drag", () => {
    const content = canvas({
      nodes: [{ id: "a", type: "text", x: 0, y: 0, width: 200, height: 80, text: "x" }],
    });
    const { container } = render(<CanvasViewer content={content} onChange={vi.fn()} />);
    const stage = stageOf(container);
    fireEvent.pointerDown(stage, { clientX: 10, clientY: 10, button: 0 });
    fireEvent.pointerMove(stage, { clientX: 60, clientY: 50 });
    fireEvent.pointerUp(stage, { clientX: 60, clientY: 50 });
    const world = container.querySelector(".glyph-canvas-world") as HTMLElement;
    expect(world.style.transform).toContain("translate(50px, 40px)");
  });

  it("does not pan when the drag starts on a node", () => {
    const content = canvas({
      nodes: [{ id: "a", type: "text", x: 0, y: 0, width: 200, height: 80, text: "x" }],
    });
    const { container } = render(<CanvasViewer content={content} onChange={vi.fn()} />);
    const node = container.querySelector(".glyph-canvas-node") as Element;
    fireEvent.pointerDown(node, { clientX: 10, clientY: 10, button: 0 });
    fireEvent.pointerMove(stageOf(container), { clientX: 60, clientY: 50 });
    const world = container.querySelector(".glyph-canvas-world") as HTMLElement;
    expect(world.style.transform).toContain("translate(0px, 0px)");
  });

  it("ignores non-primary mouse buttons for panning", () => {
    const { container } = render(<CanvasViewer content={canvas({})} onChange={vi.fn()} />);
    const stage = stageOf(container);
    fireEvent.pointerDown(stage, { clientX: 10, clientY: 10, button: 2 });
    fireEvent.pointerMove(stage, { clientX: 60, clientY: 50 });
    const world = container.querySelector(".glyph-canvas-world") as HTMLElement;
    expect(world.style.transform).toContain("translate(0px, 0px)");
  });

  it("toggles a task-list checkbox and reports the updated board", () => {
    const content = canvas({
      nodes: [{ id: "a", type: "text", x: 0, y: 0, width: 200, height: 80, text: "- [x] ship it" }],
    });
    const onChange = vi.fn();
    render(<CanvasViewer content={content} onChange={onChange} />);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toContain("- [ ] ship it");
  });

  it("restores a persisted viewport instead of refitting", () => {
    saveViewport("tab:restore-view", { x: 77, y: -33, zoom: 2 });
    const content = canvas({
      nodes: [{ id: "a", type: "text", x: 0, y: 0, width: 200, height: 80, text: "hi" }],
    });
    const { container } = render(
      <CanvasViewer content={content} onChange={vi.fn()} viewportKey="tab:restore-view" />,
    );
    const world = container.querySelector<HTMLElement>(".glyph-canvas-world");
    expect(world?.style.transform).toBe("translate(77px, -33px) scale(2)");
  });
});
