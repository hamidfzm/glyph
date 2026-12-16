import { act, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type {
  CommandContribution,
  Disposer,
  GlyphPluginContext,
  TabViewContribution,
} from "@/lib/plugins/types";
import { graphOf } from "@/test/fixtures/graph";
import { restoreRaf, stubRaf } from "@/test/raf";
import plugin from "./graphPlugin";
import type { WorkspaceGraph } from "./graphTypes";
import { loadGraphView, pruneGraphViews, saveGraphView } from "./graphViewStore";

const ROOT = "/home/me/Notes";
const OTHER_ROOT = "/home/me/Recipes";
const NOTE = "/home/me/Notes/Solo.md";
// One note: auto-fit centres it, so it sits in the middle of the canvas
// wherever the layout put it.
const SOLO = graphOf([NOTE]);
const CENTRE = { x: 400, y: 300 };

const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// A translation reads as its key followed by its values: `ns:tabLabel Notes`.
const translate = (key: string, values: Record<string, unknown> = {}) =>
  [key, ...Object.values(values)].join(" ");

/** One of the app's change events; the plugin, its store and its views all listen. */
function fakeEvent() {
  const listeners = new Set<() => void>();
  return {
    on: vi.fn((listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }),
    fire: () => {
      for (const listener of [...listeners]) listener();
    },
  };
}

function fakeContext(graph: WorkspaceGraph) {
  const language = fakeEvent();
  const vault = fakeEvent();
  const workspace = fakeEvent();
  const commandDisposers: Array<ReturnType<typeof vi.fn>> = [];
  const ctx = {
    registerTranslations: vi.fn(),
    i18n: { t: vi.fn(translate), onLanguageChange: language.on },
    commands: {
      register: vi.fn((_command: CommandContribution) => {
        const dispose = vi.fn();
        commandDisposers.push(dispose);
        return dispose;
      }),
    },
    ui: {
      registerTabView: vi.fn((_view: TabViewContribution) => vi.fn()),
      openTab: vi.fn(),
      onThemeChange: vi.fn(() => vi.fn()),
    },
    navigation: { openFile: vi.fn() },
    vault: { graph: vi.fn(async () => graph), onChange: vault.on },
    workspace: { getRoot: vi.fn<() => string | null>(() => ROOT), onChange: workspace.on },
  };
  const fire = {
    languageChange: language.fire,
    vaultChange: vault.fire,
    workspaceChange: workspace.fire,
  };
  return { ctx, fire, commandDisposers };
}

/** Activate the plugin and wait for the graph; returns what it registered. */
async function activate(graph: WorkspaceGraph = SOLO) {
  const fake = fakeContext(graph);
  await plugin.activate(fake.ctx as unknown as GlyphPluginContext);
  await flushMicrotasks();
  return {
    ...fake,
    view: fake.ctx.ui.registerTabView.mock.calls[0][0],
    command: fake.ctx.commands.register.mock.calls[0][0],
  };
}

const cleanups: Disposer[] = [];
const registerCleanup = (cleanup: Disposer) => {
  cleanups.push(cleanup);
};

/** Open the tab the way the host does, into an element of the host's, and wait for its graph. */
async function mountTab(view: TabViewContribution): Promise<HTMLElement> {
  const el = document.createElement("div");
  document.body.append(el);
  await act(async () => {
    view.mount(el, registerCleanup);
    await flushMicrotasks();
  });
  return el;
}

// Cleanup empties the plugin's React root, an update that has to land inside act.
function runCleanups(): void {
  act(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });
}

/** Give the canvas a 2D context that records its draws; returns the scale of the last one. */
function stubCanvas(): () => number {
  const context = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    fillText: vi.fn(),
  };
  (vi.spyOn(HTMLCanvasElement.prototype, "getContext") as Mock).mockReturnValue(context);
  return () => context.setTransform.mock.calls.at(-1)?.[0] as number;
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
  runCleanups();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  restoreRaf();
  pruneGraphViews(new Set());
});

describe("Graph core plugin", () => {
  it("ships every string in all five locales", async () => {
    const { ctx } = await activate();
    expect(
      ctx.registerTranslations.mock.calls.map(([locale, namespace]) => [locale, namespace]),
    ).toEqual([
      ["en", "glyph.core.graph"],
      ["de", "glyph.core.graph"],
      ["es", "glyph.core.graph"],
      ["fa", "glyph.core.graph"],
      ["zh", "glyph.core.graph"],
    ]);
    const keySets = ctx.registerTranslations.mock.calls.map(([, , resources]) =>
      Object.keys(resources).sort(),
    );
    for (const keys of keySets) expect(keys).toEqual(keySets[0]);
  });

  it("registers one tab view, with an icon and zoom commands", async () => {
    const { ctx, view } = await activate();
    expect(ctx.ui.registerTabView).toHaveBeenCalledTimes(1);
    expect(view).toEqual({
      id: "graph",
      title: expect.any(Function),
      icon: expect.stringMatching(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" .*<\/svg>$/),
      zoom: { in: expect.any(Function), out: expect.any(Function), reset: expect.any(Function) },
      mount: expect.any(Function),
    });
  });

  it.each([
    ["a POSIX root", "/home/me/Notes", "Notes"],
    ["a Windows root", "C:\\Users\\me\\Vault", "Vault"],
    ["a root ending in a separator", "/home/me/Notes/", "Notes"],
  ])("titles the tab after the workspace folder of %s", async (_name, root, folder) => {
    const { ctx, view } = await activate();
    ctx.workspace.getRoot.mockReturnValue(root);
    expect(view.title()).toBe(`glyph.core.graph:tabLabel ${folder}`);
  });

  it("titles the tab with no folder name while no workspace is open", async () => {
    const { ctx, view } = await activate();
    ctx.workspace.getRoot.mockReturnValue(null);
    view.title();
    expect(ctx.i18n.t).toHaveBeenLastCalledWith("glyph.core.graph:tabLabel", { name: "" });
  });

  it("renders the graph into the tab and removes it once cleaned up", async () => {
    const { view } = await activate();
    const el = await mountTab(view);
    expect(within(el).getByRole("img", { name: "glyph.core.graph:label" })).toBeInTheDocument();
    expect(within(el).getByRole("button", { name: "glyph.core.graph:resetView" })).toHaveAttribute(
      "title",
      "glyph.core.graph:reset",
    );

    runCleanups();
    expect(within(el).queryByRole("img")).toBeNull();
    expect(el.textContent).toBe("");
  });

  it("shows the empty state until the index has notes, then draws them", async () => {
    const { ctx, fire, view } = await activate(graphOf([]));
    const el = await mountTab(view);
    expect(within(el).getByText("glyph.core.graph:emptyState")).toBeInTheDocument();

    ctx.vault.graph.mockResolvedValue(SOLO);
    await act(async () => {
      fire.vaultChange();
      await flushMicrotasks();
    });
    expect(within(el).getByRole("img", { name: "glyph.core.graph:label" })).toBeInTheDocument();
  });

  it("opens the note pressed twice in the graph", async () => {
    const { ctx, view } = await activate();
    const canvas = within(await mountTab(view)).getByRole("img", {
      name: "glyph.core.graph:label",
    });

    press(canvas, CENTRE);
    expect(ctx.navigation.openFile).not.toHaveBeenCalled();
    press(canvas, CENTRE);
    expect(ctx.navigation.openFile).toHaveBeenCalledWith(NOTE);
  });

  it("zooms the mounted graph from the tab's zoom commands", async () => {
    const drawnScale = stubCanvas();
    const { view } = await activate();
    const el = await mountTab(view);
    const reset = within(el).getByRole("button", { name: "glyph.core.graph:resetView" });
    const fitted = drawnScale();

    act(() => view.zoom?.in());
    expect(drawnScale()).toBeGreaterThan(fitted);

    act(() => view.zoom?.out());
    expect(drawnScale()).toBeCloseTo(fitted);
    expect(reset).toBeEnabled();

    act(() => view.zoom?.reset());
    expect(reset).toBeDisabled();
  });

  it("ignores the zoom commands while the graph is not mounted", async () => {
    const drawnScale = stubCanvas();
    const { view } = await activate();
    expect(() => {
      view.zoom?.in();
      view.zoom?.out();
      view.zoom?.reset();
    }).not.toThrow();

    await mountTab(view);
    const fitted = drawnScale();
    runCleanups();
    view.zoom?.in();
    expect(drawnScale()).toBe(fitted);
  });

  it("adds one command that opens the tab, for the palette, the action bar and the View menu", async () => {
    const { ctx, view, command } = await activate();
    expect(ctx.commands.register).toHaveBeenCalledTimes(1);
    expect(command).toEqual({
      id: "open",
      title: "glyph.core.graph:open",
      icon: view.icon,
      shortcut: "CmdOrCtrl+G",
      when: "workspace",
      menu: "view",
      actionBar: true,
      run: expect.any(Function),
    });

    command.run();
    expect(ctx.ui.openTab).toHaveBeenCalledWith("graph");
  });

  it("adds the command again on a language switch, but not the tab view", async () => {
    const { ctx, fire, view, commandDisposers } = await activate();
    ctx.i18n.t.mockImplementation((key, values) => `fa ${translate(key, values)}`);
    fire.languageChange();

    expect(commandDisposers[0]).toHaveBeenCalledOnce();
    expect(ctx.commands.register).toHaveBeenCalledTimes(2);
    expect(ctx.commands.register.mock.calls[1][0].title).toBe("fa glyph.core.graph:open");
    expect(commandDisposers[1]).not.toHaveBeenCalled();
    // The tab's title is read each time it draws, so the view stays as it is.
    expect(ctx.ui.registerTabView).toHaveBeenCalledTimes(1);
    expect(view.title()).toBe("fa glyph.core.graph:tabLabel Notes");

    // The next switch removes the command the previous switch added, not the first one again.
    fire.languageChange();
    expect(commandDisposers[0]).toHaveBeenCalledOnce();
    expect(commandDisposers[1]).toHaveBeenCalledOnce();
    expect(ctx.commands.register).toHaveBeenCalledTimes(3);
  });

  it("redraws a mounted graph in the new language", async () => {
    const { ctx, fire, view } = await activate();
    const el = await mountTab(view);
    ctx.i18n.t.mockImplementation((key, values) => `fa ${translate(key, values)}`);
    act(() => fire.languageChange());
    expect(within(el).getByRole("img", { name: "fa glyph.core.graph:label" })).toBeInTheDocument();
  });

  it("keeps view memory for the open workspace only", async () => {
    const { ctx, fire } = await activate();
    saveGraphView(ROOT, { autoFit: false });
    saveGraphView(OTHER_ROOT, { autoFit: false });

    ctx.workspace.getRoot.mockReturnValue(OTHER_ROOT);
    fire.workspaceChange();
    expect(loadGraphView(ROOT)).toBeUndefined();
    expect(loadGraphView(OTHER_ROOT)).toEqual({ autoFit: false });

    ctx.workspace.getRoot.mockReturnValue(null);
    fire.workspaceChange();
    expect(loadGraphView(OTHER_ROOT)).toBeUndefined();
  });

  it("starts without the view memory an earlier run left behind", async () => {
    saveGraphView(ROOT, { autoFit: false });
    await activate();
    expect(loadGraphView(ROOT)).toBeUndefined();
  });

  it("comes back to the camera when the tab reopens, until the workspace changes", async () => {
    const { ctx, fire, view } = await activate();
    const resetIn = (el: HTMLElement) =>
      within(el).getByRole("button", { name: "glyph.core.graph:resetView" });
    await mountTab(view);
    // One frame of layout, so there is a shape for the camera to be kept against.
    act(() => raf.frame());
    act(() => view.zoom?.in());
    runCleanups();

    expect(resetIn(await mountTab(view))).toBeEnabled();
    runCleanups();

    ctx.workspace.getRoot.mockReturnValue(OTHER_ROOT);
    fire.workspaceChange();
    ctx.workspace.getRoot.mockReturnValue(ROOT);
    fire.workspaceChange();
    await flushMicrotasks();
    expect(resetIn(await mountTab(view))).toBeDisabled();
  });
});
