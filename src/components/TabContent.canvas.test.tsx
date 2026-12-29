import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { usePluginAppBridge } from "@/hooks/usePluginAppBridge";
import { useTabs } from "@/hooks/useTabs";
import { documentBody } from "@/lib/documentBody";
import { buildViewBoard, buildViewPage } from "@/lib/export/viewExport";
import { registerTranslations } from "@/lib/i18n";
import { pluginAppState } from "@/lib/plugins/appState";
import { CORE_PLUGINS, coreInstalledPlugin } from "@/lib/plugins/corePlugins";
import { blurEditableView } from "@/lib/plugins/documentViews";
import { createPluginHost, type PluginHost } from "@/lib/plugins/host";
import { canvasExports } from "@/plugins/core/canvas/exports";
import { forgetLostTexts } from "@/plugins/core/canvas/lostTextStore";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { TabsWrapper, tabsContextValue } from "@/test/fixtures/tabsContext";
import { preloadCorePlugins } from "@/test/preloadCorePlugins";
import {
  captureListener,
  changeOnDisk,
  defaultOptions,
  fileOf,
  mockWriteFile,
  resetTabsMocks,
  type TabsHook,
  writesOf,
} from "@/test/tabsHarness";
import { MarkdownMounts } from "./plugins/MarkdownMounts";
import { PluginContextMenu } from "./plugins/PluginContextMenu";
import { TabContent } from "./TabContent";

// The real canvas plugin in the real host and tabs, from the board to the disk.

vi.mock("@/lib/pickers", () => ({
  pickFolder: vi.fn(),
  pickFiles: vi.fn(),
  pickSaveDocument: vi.fn(),
  pickNewWorkspace: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(async () => undefined) }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ isFullscreen: async () => false }),
}));
vi.mock("./editor/lazyEditor", () => ({
  MarkdownEditor: ({ content }: { content: string }) => (
    <div data-testid="text-editor">{content}</div>
  ),
  SplitView: () => null,
}));

preloadCorePlugins("canvas");

const PATH = "/ws/boards/plan.canvas";
const box = { x: 0, y: 0, width: 200, height: 80 };
const card = (id: string, text: string, x = 0) => ({ id, type: "text", text, ...box, x });
const board = (...nodes: object[]) =>
  JSON.stringify({ nodes, edges: [{ id: "e", fromNode: "a", toNode: "b" }] });
const CARDS = board(card("a", "- [ ] ship"), card("b", "Second", 300));

const writeFile = vi.fn();
const tabs = { current: null } as unknown as TabsHook;
let host: PluginHost;
let onDisk: string;

function Bridge() {
  usePluginAppBridge();
  return null;
}

function Window({ autoSave }: { autoSave: boolean }) {
  tabs.current = useTabs(defaultOptions({ autoSave, autoReload: true }));
  return (
    <TabsWrapper value={tabsContextValue(tabs.current)}>
      <SidebarLayoutContext.Provider value={sidebarLayoutValue()}>
        <Bridge />
      </SidebarLayoutContext.Provider>
      <TabContent searchOpen={false} onSearchClose={() => {}} />
      <MarkdownMounts />
      <PluginContextMenu />
    </TabsWrapper>
  );
}

async function turnOn() {
  const core = CORE_PLUGINS.find((entry) => entry.settingsKey === "canvas");
  if (!core) throw new Error("canvas core plugin missing");
  await act(() => host.load(coreInstalledPlugin(core), core.load));
}

async function openBoard(content: string, mode: "view" | "edit" = "edit", autoSave = true) {
  onDisk = content;
  render(<Window autoSave={autoSave} />);
  await waitFor(() => expect(tabs.current.initializing).toBe(false));
  await act(() => tabs.current.openFolder("/ws"));
  await act(async () => {
    await tabs.current.openFile(PATH);
  });
  const { id } = tabs.current.tabs[0];
  await act(async () => tabs.current.setTabMode(id, mode));
  return id;
}

const cards = () => Array.from(document.querySelectorAll<HTMLElement>(".glyph-canvas-node"));
const edited = () => JSON.parse(fileOf(tabs).editContent ?? "null");
const field = () => screen.getByRole<HTMLInputElement>("textbox");

/** Opens a card, or the label of the connection, and types into it without leaving it. */
function typeInto(what: "card" | "label") {
  const target =
    what === "card" ? cards()[0] : (document.querySelector(".glyph-canvas-edge-hit") as Element);
  fireEvent.doubleClick(target);
  fireEvent.change(field(), { target: { value: "typed" } });
}

const lostText = () =>
  screen.getByText(/could not be saved/).closest<HTMLElement>("[role=alert]") as HTMLElement;

const typedIn = { card: () => edited().nodes[0].text, label: () => edited().edges[0].label };

beforeAll(() => {
  host = createPluginHost(vi.fn(), registerTranslations, () => pluginAppState().workspaceRoot);
});

beforeEach(async () => {
  resetTabsMocks();
  vi.mocked(ask).mockReset().mockResolvedValue(true);
  vi.mocked(openUrl).mockClear();
  writeFile.mockReset().mockResolvedValue(undefined);
  mockWriteFile(writeFile, { read_file: async () => onDisk });
  await turnOn();
});

afterEach(() => {
  cleanup();
  host.unloadAll();
  forgetLostTexts(PATH);
  vi.restoreAllMocks();
});

describe("a canvas tab", () => {
  it("draws its cards through the app's markdown, and saves a task ticked in view mode", async () => {
    await openBoard(CARDS, "view");
    fireEvent.click(await screen.findByRole("checkbox"));
    expect(edited().nodes[0].text).toBe("- [x] ship");
    await waitFor(() => expect(screen.getByRole("checkbox")).toBeChecked());
  });

  it("opens again where it was left", async () => {
    const world = () => document.querySelector<HTMLElement>(".glyph-canvas-world");
    const id = await openBoard(CARDS, "view");
    const fitted = world()?.style.transform;
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    const left = world()?.style.transform;
    expect(left).not.toBe(fitted);
    await act(async () => void (await tabs.current.closeTabs([id])));
    expect(world()).toBeNull();
    await act(async () => tabs.current.openFile(PATH));
    expect(world()?.style.transform).toBe(left);
  });

  it("shows its source, read only, once the plugin is off", async () => {
    await openBoard(CARDS, "view");
    await act(async () => host.unloadAll());
    expect(documentBody()?.querySelector("pre")).toHaveTextContent("- [ ] ship");
    expect(cards()).toEqual([]);
  });

  it("opens a card's menu in the app, and closes it with the board", async () => {
    const id = await openBoard(CARDS);
    fireEvent.contextMenu(cards()[0]);
    expect(screen.getByRole("menuitem", { name: "Edit text" })).toBeInTheDocument();
    await act(async () => tabs.current.setTabMode(id, "view"));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("asks before it opens a link card, and opens a file card in a tab", async () => {
    const link = { id: "l", type: "link", url: "https://glyph.dev", ...box };
    const file = { id: "f", type: "file", file: "../todo.md", ...box };
    await openBoard(board(link, file), "view");
    fireEvent.click(screen.getByRole("button", { name: "https://glyph.dev" }));
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith("https://glyph.dev"));
    expect(ask).toHaveBeenCalledOnce();

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "todo.md" })));
    await waitFor(() => expect(fileOf(tabs, 1).path).toBe("/ws/todo.md"));
  });
});

describe("text still being typed on a board", () => {
  it.each(["card", "label"] as const)("in a %s survives view mode", async (what) => {
    const id = await openBoard(CARDS);
    typeInto(what);
    await act(async () => tabs.current.setTabMode(id, "view"));
    expect(typedIn[what]()).toBe("typed");
  });

  it.each(["card", "label"] as const)("in a %s survives turning the plugin off", async (what) => {
    await openBoard(CARDS);
    typeInto(what);
    await act(async () => host.unloadAll());
    expect(typedIn[what]()).toBe("typed");
  });

  it("survives a drag of another card that ends the edit", async () => {
    await openBoard(CARDS);
    typeInto("card");
    fireEvent.pointerDown(cards()[1], { clientX: 0, clientY: 0 });
    // As a real press does, after the drag has begun.
    act(() => field().blur());
    fireEvent.pointerMove(cards()[1], { clientX: 10, clientY: 0 });
    fireEvent.pointerUp(cards()[1], { clientX: 10, clientY: 0 });
    expect(typedIn.card()).toBe("typed");
    expect(edited().nodes[1].x).toBeGreaterThan(300);
  });

  it("is saved when the tab closes", async () => {
    const id = await openBoard(CARDS);
    typeInto("card");
    await act(async () => expect(await tabs.current.closeTabs([id])).toBe(true));
    expect(writesOf(writeFile).at(-1)?.content).toContain('"typed"');
  });

  it("is asked about when the tab closes with Auto Save off", async () => {
    const id = await openBoard(CARDS, "edit", false);
    typeInto("card");
    await act(async () => expect(await tabs.current.closeTabs([id])).toBe(false));
    expect(writeFile).not.toHaveBeenCalled();
    expect(typedIn.card()).toBe("typed");
  });
});

describe("a change on disk while a card is being typed", () => {
  it.each(["card", "label"] as const)(
    "hands the text back when it takes the %s away",
    async (what) => {
      const fileChanged = captureListener("file-changed");
      await openBoard(CARDS);
      typeInto(what);
      onDisk = JSON.stringify({ nodes: [card("b", "Second", 300)], edges: [] });
      await changeOnDisk(fileChanged, PATH);
      expect(cards()).toHaveLength(1);
      expect(lostText()).toHaveTextContent("typed");
      expect(fileOf(tabs)).toMatchObject({ content: onDisk, dirty: false });
    },
  );

  it("keeps every text it hands back until dismissed, through a visit to another tab", async () => {
    const fileChanged = captureListener("file-changed");
    const id = await openBoard(CARDS);
    typeInto("card");
    onDisk = board(card("b", "Second", 300));
    await changeOnDisk(fileChanged, PATH);
    typeInto("card");
    fireEvent.change(field(), { target: { value: "more" } });
    onDisk = board();
    await changeOnDisk(fileChanged, PATH);
    await act(async () => tabs.current.openFile("/ws/todo.md"));
    expect(screen.queryByText(/could not be saved/)).toBeNull();
    await act(async () => tabs.current.setActiveTab(id));
    expect(lostText().querySelector("pre")?.textContent).toBe("typed\n\nmore");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/could not be saved/)).toBeNull();
  });

  it.each(["card", "connection"])("ends the selection of a %s it takes away", async (what) => {
    const fileChanged = captureListener("file-changed");
    await openBoard(CARDS);
    fireEvent.pointerDown(
      what === "card" ? cards()[0] : (document.querySelector(".glyph-canvas-edge-hit") as Element),
    );
    expect(screen.getByRole("button", { name: /^Delete/ })).toBeInTheDocument();
    onDisk = board(card("b", "Second", 300));
    await changeOnDisk(fileChanged, PATH);
    expect(screen.queryByRole("button", { name: /^Delete/ })).toBeNull();
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(fileOf(tabs)).toMatchObject({ content: onDisk, dirty: false });

    onDisk = CARDS;
    await changeOnDisk(fileChanged, PATH);
    expect(screen.queryByRole("button", { name: /^Delete/ })).toBeNull();
  });

  it("does not open a label again with the connection it brings back", async () => {
    const fileChanged = captureListener("file-changed");
    await openBoard(CARDS);
    fireEvent.doubleClick(document.querySelector(".glyph-canvas-edge-hit") as Element);
    onDisk = JSON.stringify({ ...JSON.parse(CARDS), edges: [] });
    await changeOnDisk(fileChanged, PATH);
    onDisk = CARDS;
    await changeOnDisk(fileChanged, PATH);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("ends an edit nothing was typed in with its card", async () => {
    const fileChanged = captureListener("file-changed");
    await openBoard(CARDS);
    fireEvent.doubleClick(cards()[0]);
    onDisk = board(card("b", "Second", 300));
    await changeOnDisk(fileChanged, PATH);
    fireEvent.pointerDown(cards()[0]);
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(edited().nodes).toEqual([]);
  });

  it.each([".glyph-canvas-node", ".glyph-canvas-resize", ".glyph-canvas-connector"])(
    "ends a drag of %s, and stands",
    async (target) => {
      const fileChanged = captureListener("file-changed");
      await openBoard(CARDS);
      const stage = document.querySelector(".glyph-canvas-stage") as Element;
      fireEvent.pointerDown(cards()[0]);
      fireEvent.pointerUp(stage);
      fireEvent.pointerDown(document.querySelector(target) as Element, { clientX: 0, clientY: 0 });
      fireEvent.pointerMove(stage, { clientX: 10, clientY: 0 });
      onDisk = "{ broken";
      await changeOnDisk(fileChanged, PATH);
      onDisk = board({ ...card("a", "from disk", 40), width: 500 }, card("c", "New", 900));
      await changeOnDisk(fileChanged, PATH);

      const redrawn = document.querySelector(".glyph-canvas-stage") as Element;
      const drawn = redrawn.innerHTML;
      fireEvent.pointerMove(redrawn, { clientX: 20, clientY: 0 });
      expect(redrawn.innerHTML).toBe(drawn);
      fireEvent.pointerUp(redrawn, { clientX: 20, clientY: 0 });
      expect(fileOf(tabs)).toMatchObject({ content: onDisk, dirty: false });
    },
  );

  it("wins over a field nothing was typed in", async () => {
    const fileChanged = captureListener("file-changed");
    await openBoard(CARDS);
    fireEvent.doubleClick(cards()[0]);
    onDisk = CARDS.replace("- [ ] ship", "from disk");
    await changeOnDisk(fileChanged, PATH);
    fireEvent.blur(field());
    expect(fileOf(tabs)).toMatchObject({ content: onDisk, dirty: false });
  });
});

describe("deleting what is being typed in", () => {
  it.each(["card", "label"] as const)("does not report the %s as lost", async (what) => {
    await openBoard(CARDS);
    typeInto(what);
    fireEvent.pointerDown(
      what === "card" ? cards()[0] : (document.querySelector(".glyph-canvas-edge-hit") as Element),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Delete/ }));
    expect(what === "card" ? edited().nodes : edited().edges).toHaveLength(what === "card" ? 1 : 0);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("a save or an export while a card is being typed", () => {
  // Both take the focus away and give it back at once.
  const commitTyping = () => act(() => blurEditableView()?.focus());

  it.each(["card", "label"] as const)(
    "leaves the %s open, with its text committed",
    async (what) => {
      const id = await openBoard(CARDS);
      typeInto(what);
      commitTyping();
      expect(typedIn[what]()).toBe("typed");
      expect(field()).toHaveFocus();

      fireEvent.keyDown(field(), { key: "Backspace" });
      expect(cards()).toHaveLength(2);
      fireEvent.change(field(), { target: { value: "typed on" } });
      await act(async () => tabs.current.setTabMode(id, "view"));
      expect(typedIn[what]()).toBe("typed on");
    },
  );

  it("exports the card with what was typed", async () => {
    await openBoard(CARDS);
    typeInto("card");
    commitTyping();
    expect(field()).toHaveFocus();
    const view = document.querySelector(".glyph-canvas-host") as HTMLElement;
    for (const format of ["html", "epub", "docx"] as const) {
      const page = await buildViewPage(canvasExports, view, format);
      expect(page).toContain("typed");
      expect(page).not.toContain("<textarea");
    }
    const pdf = await buildViewBoard(canvasExports, view);
    expect(pdf?.boxes.map((exported) => exported.content?.textContent?.trim())).toEqual([
      "typed",
      "Second",
    ]);
  });

  it.each(["Enter", "Escape"])("lets %s end the edit after it", async (key) => {
    await openBoard(CARDS);
    typeInto("label");
    commitTyping();
    fireEvent.keyDown(field(), { key });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(typedIn.label()).toBe("typed");
  });
});

describe("a .canvas file that is no canvas", () => {
  it.each(["view", "edit"] as const)("shows why in %s mode and is never written", async (mode) => {
    await openBoard("{ broken", mode);
    expect(screen.getByRole("alert")).toHaveTextContent("This canvas couldn't be opened.");
    expect(screen.queryByRole("button", { name: "Add card" })).toBeNull();
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(fileOf(tabs).dirty).toBe(false);
  });

  it("is left alone by a Delete meant for the board it was", async () => {
    const fileChanged = captureListener("file-changed");
    await openBoard(CARDS);
    fireEvent.pointerDown(cards()[0]);
    onDisk = "{ broken";
    await changeOnDisk(fileChanged, PATH);
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(fileOf(tabs)).toMatchObject({ content: "{ broken", dirty: false });
  });

  it("keeps the text of the file that broke under a card being typed", async () => {
    const fileChanged = captureListener("file-changed");
    mockWriteFile(writeFile, { read_file: async () => onDisk });
    await openBoard(CARDS);
    typeInto("card");
    onDisk = "{ broken";
    await changeOnDisk(fileChanged, PATH);
    // The text has nowhere to go, so the user gets it back to copy.
    expect(lostText()).toHaveTextContent("typed");
    expect(fileOf(tabs)).toMatchObject({ content: "{ broken", dirty: false });

    // A file caught half written is whole a moment later.
    onDisk = CARDS;
    await changeOnDisk(fileChanged, PATH);
    expect(cards()).toHaveLength(2);
    expect(lostText()).toHaveTextContent("typed");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

it("gives a card's table lightbox its own keys and presses", async () => {
  await openBoard(board(card("a", "| A |\n| --- |\n| one |")));
  const expand = await within(cards()[0]).findByRole("button", { name: "Expand table" });
  fireEvent.pointerDown(expand, { button: 0 });
  fireEvent.pointerUp(expand, { button: 0 });
  fireEvent.click(expand);
  const dialog = await screen.findByRole("dialog", { name: "Table viewer" });
  fireEvent.contextMenu(within(dialog).getByRole("cell", { name: "one" }));
  fireEvent.keyDown(document.body, { key: "Delete" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(cards()).toHaveLength(1);
  expect(invoke).not.toHaveBeenCalledWith("write_file", expect.anything());
});
