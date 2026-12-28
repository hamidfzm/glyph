import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppSurfaces, appServices } from "@/test/appServices";
import { CanvasNodeView } from "./CanvasNodeView";
import { exportedLink } from "./linkAddress";
import { boardRenderer } from "./testHost";
import type { CanvasNode } from "./types";

const render = boardRenderer(appServices, AppSurfaces);
const base = { id: "n", x: 0, y: 0, width: 200, height: 80 };
const text = (value: string): CanvasNode => ({ ...base, type: "text", text: value });
const link = (url: string): CanvasNode => ({ ...base, type: "link", url });
const file = (path: string): CanvasNode => ({ ...base, type: "file", file: path });

/** Renders a file card and lets the app answer whether it is an image. */
const open = (node: CanvasNode, props = {}, host = {}) =>
  act(async () => render(<CanvasNodeView node={node} {...props} />, host));

beforeEach(() => vi.clearAllMocks());

describe("CanvasNodeView", () => {
  it("renders a text node's markdown in the shared markdown-body styling", () => {
    const { container } = render(<CanvasNodeView node={text("# Hi")} />);
    const heading = screen.getByRole("heading", { name: "Hi" });
    expect(container.querySelector(".glyph-canvas-node-text.markdown-body")).toContainElement(
      heading,
    );
  });

  it("keeps a card's checkbox in place when only its handler changes", () => {
    const first = vi.fn();
    const second = vi.fn();
    const node = text("- [ ] ship");
    const { rerender } = render(<CanvasNodeView node={node} onTaskToggle={first} />);
    const box = screen.getByRole("checkbox");
    rerender(<CanvasNodeView node={node} onTaskToggle={second} />);
    expect(screen.getByRole("checkbox")).toBe(box);
    fireEvent.click(box);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(1);
  });

  it("opens a link node through the app", () => {
    render(<CanvasNodeView node={link("https://glyph.dev")} />);
    fireEvent.click(screen.getByRole("button", { name: "https://glyph.dev" }));
    expect(appServices.openExternal).toHaveBeenCalledExactlyOnceWith("https://glyph.dev");
  });

  // A board file is document content: its link card may carry any string.
  it("renders a link with a scheme the app does not open as text, without a title", () => {
    const { container } = render(<CanvasNodeView node={link("javascript:alert(1)")} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("javascript:alert(1)")).toBeInTheDocument();
    expect(container.querySelector(".glyph-canvas-node-link")).not.toHaveAttribute("title");
    expect(exportedLink(container)).toBeNull();
  });

  it("exports the address a link card has now, and none once the app does not open it", () => {
    const { container, rerender } = render(<CanvasNodeView node={link("https://glyph.dev/a")} />);
    expect(exportedLink(container)).toHaveAttribute("href", "https://glyph.dev/a");
    rerender(<CanvasNodeView node={link("https://glyph.dev/b")} interactive={false} />);
    expect(exportedLink(container)).toHaveAttribute("href", "https://glyph.dev/b");
    rerender(<CanvasNodeView node={link("javascript:alert(1)")} interactive={false} />);
    expect(exportedLink(container)).toBeNull();
  });

  it("renders an inert link card when not interactive", () => {
    render(<CanvasNodeView node={link("https://glyph.dev")} interactive={false} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("https://glyph.dev").parentElement).toHaveAttribute(
      "title",
      "https://glyph.dev",
    );
  });

  it("shows an image file at the URL the app gives, named by its file name", async () => {
    await open(file("assets\\sub\\pic.png"));
    expect(appServices.imageUrl).toHaveBeenCalledWith(
      "assets\\sub\\pic.png",
      "/ws/boards/plan.canvas",
    );
    expect(screen.getByRole("img", { name: "pic.png" })).toHaveAttribute(
      "src",
      "asset://assets\\sub\\pic.png",
    );
  });

  it("holds exports back until the app has said whether the file is an image", async () => {
    let answer = (_url: string | null) => {};
    const imageUrl = () => new Promise<string | null>((resolve) => (answer = resolve));
    const { container } = render(<CanvasNodeView node={file("pic.png")} />, { imageUrl });
    expect(container.querySelector("[aria-busy]")).toBeInTheDocument();
    await act(async () => answer("asset://pic.png"));
    expect(container.querySelector("[aria-busy]")).toBeNull();
    expect(screen.getByRole("img", { name: "pic.png" })).toBeInTheDocument();
  });

  it("ignores the answer for a file the card no longer shows", async () => {
    const answers: ((url: string | null) => void)[] = [];
    const imageUrl = () => new Promise<string | null>((resolve) => answers.push(resolve));
    const { rerender } = render(<CanvasNodeView node={file("old.png")} />, { imageUrl });
    rerender(<CanvasNodeView node={file("new.png")} />);
    await act(async () => answers[1]("asset://new.png"));
    await act(async () => answers[0]("asset://old.png"));
    expect(screen.getByRole("img")).toHaveAttribute("src", "asset://new.png");
  });

  it("opens a file inside the workspace, by its path from the root", async () => {
    await open(file("../notes/todo.md"));
    fireEvent.click(screen.getByRole("button", { name: "todo.md" }));
    expect(appServices.openFile).toHaveBeenCalledExactlyOnceWith("notes/todo.md");
  });

  it.each([
    ["not interactive", file("todo.md"), { interactive: false }, {}],
    ["outside the workspace", file("../../secret/todo.md"), {}, {}],
    ["on a board with no workspace open", file("todo.md"), {}, { workspaceRoot: null }],
  ])("renders an inert file card when %s", async (_why, node, props, host) => {
    await open(node, props, host);
    expect(screen.getByText("todo.md")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    ["1", "var(--glyph-canvas-color-1, #fb464c)"],
    [undefined, ""],
  ])("labels a group in its color %s", (color, css) => {
    render(<CanvasNodeView node={{ ...base, type: "group", label: "Backlog", color }} />);
    // The test DOM resolves var() in computed style, so read the declared value.
    expect(screen.getByText("Backlog").style.color).toBe(css);
  });
});
