import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTabs } from "@/hooks/useTabs";
import type { Disposer } from "@/lib/plugins/disposer";
import { registerDocumentView } from "@/lib/plugins/documentViews";
import type { ViewedDocument } from "@/lib/plugins/types";
import { TabsWrapper, tabsContextValue } from "@/test/fixtures/tabsContext";
import {
  captureListener,
  changeOnDisk,
  defaultOptions,
  deliver,
  fileOf,
  holdWrites,
  makeInvoker,
  mockWriteFile,
  resetTabsMocks,
  type TabsHook,
  writesOf,
} from "@/test/tabsHarness";
import { TabContent } from "./TabContent";

// An editable plugin view over the real tab state, so each case follows an
// edit from the view to the tab and to disk.

vi.mock("@/lib/pickers", () => ({
  pickFolder: vi.fn(),
  pickFiles: vi.fn(),
  pickSaveDocument: vi.fn(),
  pickNewWorkspace: vi.fn(),
}));
vi.mock("./editor/lazyEditor", () => ({
  MarkdownEditor: ({ content }: { content: string }) => (
    <div data-testid="text-editor">{content}</div>
  ),
  SplitView: () => <div data-testid="text-split" />,
}));

const PATH = "/p/plan.board";
const writeFile = vi.fn();
const tabs = { current: null } as unknown as TabsHook;
let doc: ViewedDocument;
let removeView: Disposer;

/** A view with one field, which commits on blur and when the view goes. */
function registerBoard() {
  return registerDocumentView({
    pluginId: "demo",
    id: "board",
    extensions: ["board"],
    language: "json",
    title: () => "Board",
    editable: true,
    mount(el, viewed, registerCleanup) {
      doc = viewed;
      const field = document.createElement("input");
      const mode = document.createElement("output");
      const draw = () => {
        field.value = viewed.getText();
        mode.textContent = viewed.getMode();
      };
      const commitTyped = () => {
        if (field.value !== viewed.getText()) viewed.commit(field.value);
      };
      draw();
      field.addEventListener("blur", commitTyped);
      registerCleanup(viewed.onChange(draw));
      registerCleanup(viewed.onModeChange(draw));
      registerCleanup(commitTyped);
      el.append(field, mode);
    },
  });
}

function Window({ autoSave = true }: { autoSave?: boolean }) {
  tabs.current = useTabs(defaultOptions({ autoSave, autoReload: true }));
  return (
    <TabsWrapper value={tabsContextValue(tabs.current)}>
      <TabContent searchOpen={false} onSearchClose={() => {}} />
    </TabsWrapper>
  );
}

async function openBoard(mode: "view" | "edit" | "split" = "edit", autoSave = true) {
  render(<Window autoSave={autoSave} />);
  await waitFor(() => expect(tabs.current.initializing).toBe(false));
  await act(async () => {
    await tabs.current.openFile(PATH);
  });
  const { id } = tabs.current.tabs[0];
  act(() => tabs.current.setTabMode(id, mode));
  return id;
}

it("keeps a fixed position drawn in the view off the window's buttons", async () => {
  await openBoard();
  // Clipped by title-bar.css, which jsdom does not lay out.
  expect(document.querySelector("[data-editable-view]")).toHaveClass("markdown-host");
});

const field = () => screen.getByRole<HTMLInputElement>("textbox");
const type = (value: string) => {
  field().focus();
  field().value = value;
};

beforeEach(() => {
  resetTabsMocks();
  vi.mocked(ask).mockReset();
  writeFile.mockReset().mockResolvedValue(undefined);
  mockWriteFile(writeFile, { read_file: async () => "one" });
  removeView = registerBoard();
});

afterEach(() => {
  cleanup();
  removeView();
  vi.restoreAllMocks();
});

describe("an editable plugin view", () => {
  it.each([
    ["view", "view"],
    ["edit", "edit"],
    ["split", "edit"],
  ] as const)("fills the tab in %s mode and is told %s", async (mode, told) => {
    await openBoard(mode);
    expect(screen.getByRole("status")).toHaveTextContent(told);
    expect(screen.queryByText(/read-only source view/i)).toBeNull();
    expect(document.querySelector("[data-scroll-container]")).toBeNull();
  });

  it("stays mounted, and is told, when the mode changes", async () => {
    const id = await openBoard("view");
    const before = field();
    act(() => tabs.current.setTabMode(id, "edit"));
    expect(field()).toBe(before);
    expect(screen.getByRole("status")).toHaveTextContent("edit");
  });

  it("puts a commit in the tab's unsaved text, where undo and redo reach it", async () => {
    const id = await openBoard();
    act(() => expect(doc.commit("two")).toBe(true));
    expect(fileOf(tabs)).toMatchObject({ editContent: "two", dirty: true });
    expect(writeFile).not.toHaveBeenCalled();

    await act(() => tabs.current.undoEdit(id));
    expect(field().value).toBe("one");
    await act(() => tabs.current.redoEdit(id));
    expect(field().value).toBe("two");
  });

  it("keeps a commit made in view mode as unsaved text too, the latest one winning", async () => {
    await openBoard("view");
    act(() => {
      doc.commit("two");
      doc.commit("one");
    });
    expect(fileOf(tabs)).toMatchObject({ editContent: "one", dirty: true });
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("builds a second commit on the first, before anything has redrawn", async () => {
    await openBoard();
    act(() => {
      doc.commit(`${doc.getText()} two`);
      doc.commit(`${doc.getText()} three`);
    });
    expect(fileOf(tabs).editContent).toBe("one two three");
  });

  it("can empty the document", async () => {
    await openBoard();
    act(() => expect(doc.commit("")).toBe(true));
    expect(fileOf(tabs).editContent).toBe("");
  });

  it("follows the file on disk while clean, and keeps its edits while dirty", async () => {
    const fileChanged = captureListener("file-changed");
    let onDisk = "one";
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ read_file: async () => onDisk }) as typeof invoke,
    );
    await openBoard();
    onDisk = "from outside";
    await changeOnDisk(fileChanged, PATH);
    expect(field().value).toBe("from outside");

    type("mine");
    act(() => field().blur());
    onDisk = "outside again";
    await changeOnDisk(fileChanged, PATH);
    expect(field().value).toBe("mine");
  });
});

describe("text still being typed in an editable plugin view", () => {
  it("is in the tab when the plugin is turned off", async () => {
    await openBoard();
    type("typed");
    await act(async () => removeView());
    expect(screen.getByTestId("text-editor")).toHaveTextContent("typed");
    expect(fileOf(tabs)).toMatchObject({ editContent: "typed", dirty: true });
  });

  it("goes to its own tab when another one comes in front", async () => {
    await openBoard();
    type("typed");
    await act(async () => {
      await tabs.current.openFile("/p/note.md");
    });
    expect(fileOf(tabs, 0)).toMatchObject({ path: PATH, editContent: "typed", dirty: true });
    expect(fileOf(tabs, 1)).toMatchObject({ content: "one", dirty: false });
  });

  it.each(["view", "edit"] as const)("is saved when the tab closes in %s mode", async (mode) => {
    const id = await openBoard(mode);
    type("typed");
    await act(async () => expect(await tabs.current.closeTabs([id])).toBe(true));
    expect(writesOf(writeFile)).toEqual([{ path: PATH, content: "typed" }]);
  });

  it.each(["view", "edit"] as const)(
    "is asked about when its save fails as the tab closes in %s mode",
    async (mode) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.mocked(ask).mockResolvedValue(false);
      writeFile.mockRejectedValue(new Error("disk full"));
      const id = await openBoard(mode);
      type("typed");
      await act(async () => expect(await tabs.current.closeTabs([id])).toBe(false));
      expect(ask).toHaveBeenCalledOnce();
      expect(fileOf(tabs)).toMatchObject({ editContent: "typed", dirty: true });
    },
  );

  it("is saved when it was typed while the close was saving", async () => {
    const id = await openBoard();
    const held = holdWrites(1, { read_file: async () => "one" });
    type("typed");
    let closing: Promise<boolean> | undefined;
    await act(async () => {
      closing = tabs.current.closeTabs([id]);
      await held.started[0].promise;
    });
    type("typed more");
    await deliver(() => held.release[0].resolve());
    expect(await closing).toBe(true);
    expect(writesOf(held.writeFile).at(-1)).toEqual({ path: PATH, content: "typed more" });
  });

  it("is one undo step when the field loses focus and the view then goes", async () => {
    const id = await openBoard("view");
    type("typed");
    await act(async () => {
      field().blur();
      await tabs.current.openFile("/p/note.md");
    });
    await act(() => tabs.current.undoEdit(id));
    await act(() => tabs.current.undoEdit(id));
    expect(fileOf(tabs).editContent).toBe("one");
    await act(() => tabs.current.redoEdit(id));
    expect(fileOf(tabs).editContent).toBe("typed");
  });

  it("is asked about when the tab closes with Auto Save off", async () => {
    const id = await openBoard("edit", false);
    type("typed");
    await act(async () => expect(await tabs.current.closeTabs([id])).toBe(false));
    expect(fileOf(tabs)).toMatchObject({ editContent: "typed", dirty: true });
    expect(writeFile).not.toHaveBeenCalled();
  });
});

describe("a commit from an editable plugin view that is gone", () => {
  it("is refused, so it cannot replace newer text", async () => {
    const id = await openBoard();
    const stale = doc;
    await act(async () => removeView());
    act(() => tabs.current.updateEditContent(id, "newer"));
    act(() => expect(stale.commit("older")).toBe(false));
    expect(fileOf(tabs).editContent).toBe("newer");
  });
});

describe("an editable plugin view that throws in mount()", () => {
  it("leaves the source on screen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    removeView();
    removeView = registerDocumentView({
      pluginId: "demo",
      id: "broken",
      extensions: ["board"],
      language: "json",
      title: () => "Broken",
      editable: true,
      mount: () => {
        throw new Error("plugin bug");
      },
    });
    await openBoard();
    expect(screen.getByText(/read-only source view/i)).toBeInTheDocument();
  });
});
