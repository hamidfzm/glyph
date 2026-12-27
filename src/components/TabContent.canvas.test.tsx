import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { usePluginAppBridge } from "@/hooks/usePluginAppBridge";
import { useTabs } from "@/hooks/useTabs";
import { documentBody } from "@/lib/documentBody";
import { registerTranslations } from "@/lib/i18n";
import { pluginAppState } from "@/lib/plugins/appState";
import { CORE_PLUGINS, coreInstalledPlugin } from "@/lib/plugins/corePlugins";
import { createPluginHost, type PluginHost } from "@/lib/plugins/host";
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
  vi.restoreAllMocks();
});

describe("a canvas tab", () => {
  it("draws its cards through the app's markdown, and saves a task ticked in view mode", async () => {
    await openBoard(CARDS, "view");
    fireEvent.click(await screen.findByRole("checkbox"));
    expect(edited().nodes[0].text).toBe("- [x] ship");
    await waitFor(() => expect(screen.getByRole("checkbox")).toBeChecked());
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

describe("a .canvas file that is no canvas", () => {
  it.each(["view", "edit"] as const)("shows why in %s mode and is never written", async (mode) => {
    await openBoard("{ broken", mode);
    expect(screen.getByRole("alert")).toHaveTextContent("This canvas couldn't be opened.");
    expect(screen.queryByRole("button", { name: "Add card" })).toBeNull();
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(fileOf(tabs).dirty).toBe(false);
  });

  it("keeps the text of the file that broke under a card being typed", async () => {
    const fileChanged = captureListener("file-changed");
    mockWriteFile(writeFile, { read_file: async () => onDisk });
    await openBoard(CARDS);
    typeInto("card");
    onDisk = "{ broken";
    await changeOnDisk(fileChanged, PATH);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(fileOf(tabs)).toMatchObject({ content: "{ broken", dirty: false });
  });
});

it("gives a card's table lightbox its own keys and presses", async () => {
  await openBoard(board(card("a", "| A |\n| --- |\n| one |")));
  const expand = await within(cards()[0]).findByRole("button", { name: "Expand table" });
  fireEvent.pointerDown(expand, { button: 0 });
  fireEvent.pointerUp(expand, { button: 0 });
  fireEvent.click(expand);
  const dialog = screen.getByRole("dialog", { name: "Table viewer" });
  fireEvent.contextMenu(within(dialog).getByRole("cell", { name: "one" }));
  fireEvent.keyDown(document.body, { key: "Delete" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(cards()).toHaveLength(1);
  expect(invoke).not.toHaveBeenCalledWith("write_file", expect.anything());
});
