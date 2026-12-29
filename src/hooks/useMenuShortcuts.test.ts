import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { UnsavedChangesModal } from "@/components/modals/UnsavedChangesModal";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { coverApp } from "@/lib/appCover";
import type { MenuFlags } from "@/lib/appMenu";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type { MenuEventHandlers } from "./useMenuEvents";
import { useMenuShortcuts } from "./useMenuShortcuts";

// A registry entry nothing else knows about: no handler in menuEventActions and
// no accelerator from resolveBindings. Registering a menu command without
// wiring it up must skip the binding rather than throw.
vi.mock("@/lib/bindableCommands", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/bindableCommands")>();
  return {
    ...actual,
    BINDABLE_COMMANDS: [
      ...actual.BINDABLE_COMMANDS,
      {
        id: "unwired",
        label: "Unwired",
        category: "File",
        defaultAccelerator: "CmdOrCtrl+J",
        event: "menu-unwired",
        nativeMenu: true,
      },
    ],
  };
});

function makeHandlers(): MenuEventHandlers {
  return {
    newDocument: vi.fn(),
    openFile: vi.fn(),
    openFolder: vi.fn(),
    newWorkspace: vi.fn(),
    save: vi.fn(),
    toggleAutoSave: vi.fn(),
    closeTab: vi.fn(),
    closeWorkspace: vi.fn(),
    closeWindow: vi.fn(),
    toggleFilesSidebar: vi.fn(),
    toggleOutlineSidebar: vi.fn(),
    toggleFocusMode: vi.fn(),
    resetView: vi.fn(),
    openSettings: vi.fn(),
    managePlugins: vi.fn(),
    find: vi.fn(),
    searchWorkspace: vi.fn(),
    toggleEdit: vi.fn(),
    print: vi.fn(),
    exportHtml: vi.fn(),
    exportDocx: vi.fn(),
    exportEpub: vi.fn(),
    exportPdf: vi.fn(),
    exportWebsite: vi.fn(),
    copyShareLink: vi.fn(),
    workspaceSettings: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    zoomReset: vi.fn(),
    aiAction: vi.fn(),
    aiChat: vi.fn(),
    readAloud: vi.fn(),
    documentation: vi.fn(),
    releaseNotes: vi.fn(),
    reportIssue: vi.fn(),
  };
}

function dispatch(init: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
  document.dispatchEvent(event);
  return event;
}

const FLAGS: MenuFlags = {
  hasTab: true,
  hasFile: true,
  hasContent: true,
  hasWorkspace: true,
  aiConfigured: true,
  ttsAvailable: true,
  hasDirty: false,
  autoSave: false,
  canShareLink: true,
};

function setup(
  platform: "windows" | "linux" | "macos" = "windows",
  initialFlags: MenuFlags = FLAGS,
  overrides: Record<string, string> = {},
) {
  const handlers = makeHandlers();
  const value = {
    settings: { ...DEFAULT_SETTINGS, keybindings: { overrides } },
  } as SettingsContextValue;
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(SettingsContext.Provider, { value }, children);
  const view = renderHook((flags) => useMenuShortcuts({ platform, handlers, flags }), {
    initialProps: initialFlags,
    wrapper,
  });
  return { ...view, handlers };
}

describe("useMenuShortcuts", () => {
  // With no native menu on Windows and Linux, nothing else runs these.
  it.each([
    ["starts a document on Ctrl+N", { code: "KeyN", key: "n" }, "newDocument"],
    [
      "closes the window on Ctrl+Shift+W",
      { code: "KeyW", key: "w", shiftKey: true },
      "closeWindow",
    ],
    ["opens a file on Ctrl+O", { code: "KeyO", key: "o" }, "openFile"],
    ["opens a folder on Ctrl+Shift+O", { code: "KeyO", key: "o", shiftKey: true }, "openFolder"],
    ["saves on Ctrl+S", { code: "KeyS", key: "s" }, "save"],
    ["prints on Ctrl+P", { code: "KeyP", key: "p" }, "print"],
    ["closes a tab on Ctrl+W", { code: "KeyW", key: "w" }, "closeTab"],
    ["finds on Ctrl+F", { code: "KeyF", key: "f" }, "find"],
    ["toggles the files sidebar on Ctrl+B", { code: "KeyB", key: "b" }, "toggleFilesSidebar"],
    ["toggles edit mode on Ctrl+E", { code: "KeyE", key: "e" }, "toggleEdit"],
    ["opens settings on Ctrl+,", { code: "Comma", key: "," }, "openSettings"],
    ["zooms in on Ctrl+=", { code: "Equal", key: "=" }, "zoomIn"],
    ["zooms out on Ctrl+-", { code: "Minus", key: "-" }, "zoomOut"],
    ["resets zoom on Ctrl+0", { code: "Digit0", key: "0" }, "zoomReset"],
  ])("%s", (_name, init, handlerKey) => {
    const { handlers } = setup();
    const event = dispatch({ ...init, ctrlKey: true });
    expect(handlers[handlerKey as keyof MenuEventHandlers]).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
  });

  it("runs them on Linux too", () => {
    const { handlers } = setup("linux");
    dispatch({ code: "KeyO", key: "o", ctrlKey: true });
    expect(handlers.openFile).toHaveBeenCalledOnce();
  });

  it("leaves the command palette to its own listener so it cannot fire twice", () => {
    const { handlers } = setup();
    dispatch({ code: "KeyK", key: "k", ctrlKey: true });
    // The palette has a dedicated document listener; handling it here as well
    // would toggle it open and shut again.
    expect(handlers.openSettings).not.toHaveBeenCalled();
  });

  it("does nothing for a disabled item, nor leaves its key to the webview", () => {
    const { handlers, rerender } = setup("linux", { ...FLAGS, hasFile: false });
    const find = () => dispatch({ code: "KeyF", key: "f", ctrlKey: true });
    expect(find().defaultPrevented).toBe(true);
    expect(handlers.find).not.toHaveBeenCalled();

    rerender(FLAGS);
    find();
    expect(handlers.find).toHaveBeenCalledOnce();
  });

  it("runs nothing behind a prompt, nor leaves its key to the webview", () => {
    const { handlers } = setup("windows", FLAGS, {
      "open-command-palette": "CmdOrCtrl+P",
      print: "CmdOrCtrl+Alt+P",
      "navigate-back": "CmdOrCtrl+G",
    });
    render(createElement(UnsavedChangesModal, { files: ["/a.md"], onChoose: vi.fn() }));
    const save = screen.getByRole("button", { name: "Save" });
    const press = (code: string, key: string, shiftKey = false) =>
      fireEvent.keyDown(save, { code, key, ctrlKey: true, shiftKey });
    // False when a listener cancels the key.
    expect(press("KeyF", "f")).toBe(false);
    expect(handlers.find).not.toHaveBeenCalled();
    // The listeners of other commands are behind the prompt too.
    expect(press("KeyP", "p")).toBe(false);
    expect(press("KeyG", "g")).toBe(false);
    // Copy is no command of the app's, and a field needs undo and redo.
    expect(press("KeyC", "c")).toBe(true);
    expect(press("KeyZ", "z")).toBe(true);
    expect(press("KeyZ", "Z", true)).toBe(true);
  });

  it("runs nothing behind the image viewer, such as closing the document", () => {
    const { handlers } = setup();
    const uncover = coverApp("above");
    const event = dispatch({ code: "KeyW", key: "w", ctrlKey: true });
    // The window is not behind anything.
    dispatch({ code: "KeyW", key: "W", ctrlKey: true, shiftKey: true });
    uncover();
    expect(handlers.closeTab).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
    expect(handlers.closeWindow).toHaveBeenCalledOnce();
  });

  it("runs the command a user put on a key over the one it is the default of", () => {
    const { handlers } = setup("windows", FLAGS, { "open-settings": "CmdOrCtrl+N" });
    dispatch({ code: "KeyN", key: "n", ctrlKey: true });
    expect(handlers.openSettings).toHaveBeenCalledOnce();
    expect(handlers.newDocument).not.toHaveBeenCalled();
  });

  it("stays off on macOS, where the native accelerators are delivered", () => {
    const { handlers } = setup("macos");
    dispatch({ code: "KeyO", key: "o", metaKey: true });
    expect(handlers.openFile).not.toHaveBeenCalled();
    render(createElement(UnsavedChangesModal, { files: ["/a.md"], onChoose: vi.fn() }));
    const save = screen.getByRole("button", { name: "Save" });
    expect(fireEvent.keyDown(save, { code: "KeyO", key: "o", metaKey: true })).toBe(true);
  });

  it("ignores keys pressed without the modifier", () => {
    const { handlers } = setup();
    const event = dispatch({ code: "KeyO", key: "o" });
    expect(handlers.openFile).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("skips a registered command that has no handler wired up", () => {
    const { handlers } = setup();
    const event = dispatch({ code: "KeyJ", key: "j", ctrlKey: true });
    // Nothing fires, the key is left for the page, and no error is thrown.
    expect(event.defaultPrevented).toBe(false);
    for (const handler of Object.values(handlers)) {
      expect(handler).not.toHaveBeenCalled();
    }
  });

  it("stops listening after unmount", () => {
    const { unmount, handlers } = setup();
    unmount();
    dispatch({ code: "KeyO", key: "o", ctrlKey: true });
    expect(handlers.openFile).not.toHaveBeenCalled();
  });
});
