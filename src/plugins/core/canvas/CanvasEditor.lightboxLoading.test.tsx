import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AppSurfaces, appServices, isAppCovered } from "@/test/appServices";
import { CanvasEditor } from "./CanvasEditor";
import { nodesOf } from "./testBoards";
import { boardRenderer } from "./testHost";

const render = boardRenderer(appServices, AppSurfaces);

// Held back, as while the viewer's code is still on its way.
const viewer = vi.hoisted(() => {
  let arrive = () => {};
  const arrival = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return { arrival, arrive: () => arrive() };
});
vi.mock("@/components/markdown/Lightbox", async (importOriginal) => {
  await viewer.arrival;
  return importOriginal();
});

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ isFullscreen: () => Promise.resolve(false) }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(undefined)) }));

const cardWith = (text: string) =>
  JSON.stringify({
    nodes: [{ id: "c", type: "text", x: 0, y: 0, width: 400, height: 200, text }],
    edges: [],
  });

// Before the test that lets the viewer arrive. A table's button keeps the focus,
// so the key reaches the board from inside it.
it("keeps Delete off the board while a table's viewer loads, and Escape leaves the focus", () => {
  const onChange = vi.fn();
  const table = cardWith("| A |\n| --- |\n| one |");
  const { container } = render(<CanvasEditor content={table} onChange={onChange} />);
  const expand = screen.getByRole("button", { name: "Expand table" });
  fireEvent.pointerDown(expand, { button: 0 });
  fireEvent.pointerUp(expand, { button: 0 });
  expand.focus();
  fireEvent.click(expand);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(isAppCovered()).toBe(true);

  fireEvent.keyDown(expand, { key: "Delete" });
  expect(onChange).not.toHaveBeenCalled();
  expect(nodesOf(container)).toHaveLength(1);

  fireEvent.keyDown(expand, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(isAppCovered()).toBe(false);
  expect(expand).toHaveFocus();
});

it("keeps keys and presses off the board while the image viewer loads", async () => {
  const onChange = vi.fn();
  const { container } = render(
    <CanvasEditor
      content={cardWith("![Chart](https://example.com/chart.png)")}
      onChange={onChange}
    />,
  );
  const image = within(nodesOf(container)[0] as HTMLElement).getByRole("img", { name: "Chart" });
  const openImage = () => {
    fireEvent.pointerDown(image, { button: 0 });
    fireEvent.pointerUp(image, { button: 0 });
    fireEvent.click(image);
  };
  openImage();

  // Pressing the image selected its card, so Delete would remove it.
  const waiting = screen.getByRole("dialog", { name: "Image viewer" });
  expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: "Delete" });
  fireEvent.pointerDown(waiting, { button: 0, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(waiting, { clientX: 200, clientY: 120 });
  fireEvent.pointerUp(waiting, { clientX: 200, clientY: 120 });
  fireEvent.doubleClick(waiting);
  expect(onChange).not.toHaveBeenCalled();
  expect(nodesOf(container)).toHaveLength(1);

  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  openImage();
  await act(async () => viewer.arrive());
  expect(await screen.findByRole("dialog", { name: "Image: Chart" })).toBeInTheDocument();
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
});
