import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { graphOf } from "@/test/fixtures/graph";
import { restoreRaf, stubRaf } from "@/test/raf";
import { GraphTab } from "./GraphTab";
import { createGraphStore } from "./graphStore";
import type { WorkspaceGraph } from "./graphTypes";
import { pruneGraphViews } from "./graphViewStore";
import de from "./locales/de.json";
import en from "./locales/en.json";
import type { ZoomTarget } from "./useGraphZoomCommands";

const ROOT = "/workspace";
const NOTE = "/workspace/Solo.md";
// One note: auto-fit centres it, so it sits in the middle of the canvas
// wherever the layout put it.
const SOLO = graphOf([NOTE]);
const CENTRE = { x: 400, y: 300 };

const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const defaultProps = {
  t: (key: string) => (en as Record<string, string>)[key],
  i18n: { onLanguageChange: () => () => {} },
  onOpenFile: vi.fn(),
  onThemeChange: () => () => {},
  zoomTarget: { current: null } as ZoomTarget,
};

/** The real store over a fake workspace index, with its first answer already in. */
async function storeWith(graph: WorkspaceGraph, root: string | null = ROOT) {
  const fire = { vaultChange: () => {}, workspaceChange: () => {} };
  const ctx = {
    vault: {
      graph: vi.fn(async () => graph),
      onChange: vi.fn((listener: () => void) => {
        fire.vaultChange = listener;
        return vi.fn();
      }),
    },
    workspace: {
      getRoot: vi.fn<() => string | null>(() => root),
      onChange: vi.fn((listener: () => void) => {
        fire.workspaceChange = listener;
        return vi.fn();
      }),
    },
  };
  const store = createGraphStore(ctx as unknown as Parameters<typeof createGraphStore>[0]);
  store.subscribe(() => {});
  await flushMicrotasks();
  return { store, ctx, fire };
}

function press(canvas: HTMLElement, point: { x: number; y: number }) {
  fireEvent.pointerDown(canvas, { pointerId: 1, clientX: point.x, clientY: point.y });
  fireEvent.pointerUp(canvas, { pointerId: 1, clientX: point.x, clientY: point.y });
}

let raf: ReturnType<typeof stubRaf>;

beforeEach(() => {
  // The layout only moves when a test pumps a frame.
  raf = stubRaf();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    width: 800,
    height: 600,
    left: 0,
    top: 0,
  } as DOMRect);
});

afterEach(() => {
  vi.restoreAllMocks();
  restoreRaf();
  pruneGraphViews(new Set());
});

describe("GraphTab", () => {
  it("draws the open workspace's graph", async () => {
    const { store } = await storeWith(SOLO);
    render(<GraphTab {...defaultProps} store={store} />);
    expect(screen.getByRole("img", { name: "Workspace graph" })).toBeInTheDocument();
  });

  it("shows neither the graph nor the empty state before the first answer", async () => {
    const { store, ctx, fire } = await storeWith(SOLO);
    ctx.workspace.getRoot.mockReturnValue("/elsewhere");
    ctx.vault.graph.mockReturnValue(new Promise(() => {}));
    fire.workspaceChange();
    const { container } = render(<GraphTab {...defaultProps} store={store} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the empty state without a workspace", async () => {
    const { store } = await storeWith(SOLO, null);
    render(<GraphTab {...defaultProps} store={store} />);
    expect(screen.getByText(/No notes to graph yet/)).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("draws the notes an index change brings", async () => {
    const { store, ctx, fire } = await storeWith(graphOf([]));
    render(<GraphTab {...defaultProps} store={store} />);
    expect(screen.getByText(/No notes to graph yet/)).toBeInTheDocument();

    ctx.vault.graph.mockResolvedValue(SOLO);
    await act(async () => {
      fire.vaultChange();
      await flushMicrotasks();
    });
    expect(screen.getByRole("img", { name: "Workspace graph" })).toBeInTheDocument();
    expect(screen.queryByText(/No notes to graph yet/)).toBeNull();
  });

  it("opens the note pressed twice in the graph", async () => {
    const onOpenFile = vi.fn();
    const { store } = await storeWith(SOLO);
    render(<GraphTab {...defaultProps} store={store} onOpenFile={onOpenFile} />);
    const canvas = screen.getByRole("img", { name: "Workspace graph" });

    press(canvas, CENTRE);
    expect(onOpenFile).not.toHaveBeenCalled();
    press(canvas, CENTRE);
    expect(onOpenFile).toHaveBeenCalledWith(NOTE);
  });

  it("comes back to the camera the workspace was left with", async () => {
    const zoomTarget: ZoomTarget = { current: null };
    const { store } = await storeWith(SOLO);
    const first = render(<GraphTab {...defaultProps} store={store} zoomTarget={zoomTarget} />);
    // One frame of layout, so there is a shape for the camera to be kept against.
    act(() => raf.frame());
    act(() => zoomTarget.current?.zoomIn());
    expect(screen.getByRole("button", { name: "Reset view" })).toBeEnabled();
    first.unmount();

    render(<GraphTab {...defaultProps} store={store} zoomTarget={zoomTarget} />);
    expect(screen.getByRole("button", { name: "Reset view" })).toBeEnabled();
  });

  it("starts another workspace on a view of its own", async () => {
    const zoomTarget: ZoomTarget = { current: null };
    const { store, ctx, fire } = await storeWith(SOLO);
    render(<GraphTab {...defaultProps} store={store} zoomTarget={zoomTarget} />);
    act(() => zoomTarget.current?.zoomIn());
    expect(screen.getByRole("button", { name: "Reset view" })).toBeEnabled();

    ctx.workspace.getRoot.mockReturnValue("/elsewhere");
    ctx.vault.graph.mockResolvedValue(graphOf(["/elsewhere/Other.md"]));
    await act(async () => {
      fire.workspaceChange();
      await flushMicrotasks();
    });
    // The camera taken by hand stayed with the workspace it was taken in.
    expect(screen.getByRole("button", { name: "Reset view" })).toBeDisabled();
  });

  it("reads its strings again after a language switch", async () => {
    let strings: Record<string, string> = en;
    const languageListeners = new Set<() => void>();
    const i18n = {
      onLanguageChange: (listener: () => void) => {
        languageListeners.add(listener);
        return () => {
          languageListeners.delete(listener);
        };
      },
    };
    const { store } = await storeWith(SOLO);
    render(<GraphTab {...defaultProps} store={store} t={(key) => strings[key]} i18n={i18n} />);
    expect(screen.getByRole("img", { name: en.label })).toBeInTheDocument();

    strings = de;
    act(() => {
      for (const listener of languageListeners) listener();
    });
    expect(screen.getByRole("img", { name: de.label })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: de.resetView })).toBeInTheDocument();
  });
});
