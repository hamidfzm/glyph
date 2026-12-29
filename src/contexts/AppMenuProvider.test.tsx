import { message } from "@tauri-apps/plugin-dialog";
import { platform } from "@tauri-apps/plugin-os";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppMenuButton } from "@/components/layout/AppMenuButton";
import type { MenuEventHandlers } from "@/hooks/useMenuEvents";
import { i18n } from "@/lib/i18n";
import { createRegistry } from "@/lib/plugins/registry";
import type { CommandEntry, ExporterEntry } from "@/lib/plugins/types";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import { AppMenuProvider } from "./AppMenuProvider";
import { PluginsContext } from "./PluginsContext";

vi.mock("@tauri-apps/plugin-dialog", () => ({ message: vi.fn(() => Promise.resolve()) }));

const flags = {
  hasTab: true,
  hasFile: true,
  hasContent: true,
  hasWorkspace: false,
  aiConfigured: true,
  ttsAvailable: false,
  hasDirty: false,
  autoSave: true,
  canShareLink: false,
};

const defaultProps = {
  flags,
  handlers: {} as MenuEventHandlers,
  openPalette: vi.fn(),
  runPluginExporter: vi.fn(),
};

function setup(over: Partial<typeof defaultProps> = {}) {
  const exporters = createRegistry<ExporterEntry>();
  const commands = createRegistry<CommandEntry>();
  const run = vi.fn();
  const slides = {
    pluginId: "x",
    id: "slides",
    label: "Slides",
    extension: "html",
    build: vi.fn(),
  };
  exporters.register(slides);
  commands.register({
    pluginId: "x",
    id: "today",
    title: "Open Today's Note",
    menu: "file",
    shortcut: "CmdOrCtrl+Shift+T",
    when: "workspace",
    run,
  });
  commands.register({ pluginId: "x", id: "show", title: "Slide Show", menu: "view", run });
  render(
    <PluginsContext.Provider value={pluginsContextValue({ exporters, commands })}>
      <AppMenuProvider {...defaultProps} {...over}>
        <AppMenuButton />
        <p>Some text</p>
        <input aria-label="field" />
      </AppMenuProvider>
    </PluginsContext.Provider>,
  );
  return { run, slides };
}

const button = () => screen.getByRole("button", { name: "Glyph menu" });
const row = (name: string) => screen.getByRole("menuitem", { name });

/** Click the button and wait for the menu, which loads on the first opening. */
async function openMenu() {
  fireEvent.click(button());
  await screen.findByRole("menu", { name: "Glyph" });
}

describe("the app menu", () => {
  beforeEach(() => {
    vi.mocked(platform).mockReturnValue("windows");
  });
  afterEach(() => {
    vi.mocked(platform).mockReturnValue("macos");
  });

  it("opens from the button, says so, and closes on a second press", async () => {
    setup();
    expect(button()).toHaveAttribute("aria-expanded", "false");
    await openMenu();
    expect(button()).toHaveAttribute("aria-expanded", "true");

    fireEvent.pointerDown(button());
    fireEvent.mouseDown(button());
    fireEvent.click(button(), { detail: 1 });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens on Alt and returns the focus to where it was on Escape", async () => {
    setup();
    const field = screen.getByLabelText("field");
    field.focus();
    fireEvent.keyDown(field, { key: "Alt" });
    fireEvent.keyUp(field, { key: "Alt" });
    const menu = await screen.findByRole("menu", { name: "Glyph" });
    expect(menu).toHaveFocus();

    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(field).toHaveFocus();
  });

  it("gives back the text selected in the page on Escape", async () => {
    setup();
    const selection = document.getSelection() as Selection;
    selection.selectAllChildren(screen.getByText("Some text"));
    await openMenu();
    // As WebKit does once the menu takes the focus.
    selection.removeAllRanges();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(selection.toString()).toBe("Some text");
  });

  it("runs a command after the focus is back, so a dialog it opens returns it there too", async () => {
    let focused: Element | null = null;
    const openSettings = vi.fn(() => {
      focused = document.activeElement;
    });
    setup({ handlers: { openSettings } as unknown as MenuEventHandlers });
    const field = screen.getByLabelText("field");
    field.focus();
    await openMenu();
    fireEvent.click(row("File"));
    expect(row("Settings…")).toHaveAttribute("aria-keyshortcuts", "Control+,");
    fireEvent.click(row("Settings…"));
    expect(openSettings).toHaveBeenCalledOnce();
    expect(focused).toBe(field);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("keeps the Enter that chose a row from what gets the focus back", async () => {
    setup({ handlers: { toggleFocusMode: vi.fn() } as unknown as MenuEventHandlers });
    const field = screen.getByLabelText("field");
    field.focus();
    await openMenu();
    fireEvent.click(row("View"));
    fireEvent.click(row("Focus Mode"));
    expect(field).toHaveFocus();
    // False once the default is prevented.
    expect(fireEvent.keyDown(field, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(true);
  });

  it("passes an AI action its name and opens the palette", async () => {
    const aiAction = vi.fn();
    const openPalette = vi.fn();
    setup({ handlers: { aiAction } as unknown as MenuEventHandlers, openPalette });
    await openMenu();
    fireEvent.click(row("AI"));
    fireEvent.click(row("Simplify Document"));
    expect(aiAction).toHaveBeenCalledExactlyOnceWith("simplify");

    await openMenu();
    fireEvent.click(row("View"));
    fireEvent.click(row("Command Palette…"));
    expect(openPalette).toHaveBeenCalledOnce();
  });

  it("lists what plugins add, with their shortcut and workspace condition", async () => {
    const runPluginExporter = vi.fn();
    const { run, slides } = setup({ runPluginExporter });
    await openMenu();
    fireEvent.click(row("File"));
    // No workspace is open.
    const today = row("Open Today's Note");
    expect(today).toHaveAttribute("aria-disabled", "true");
    expect(within(today).getByText("Ctrl+Shift+T")).toBeInTheDocument();
    fireEvent.click(row("Export"));
    fireEvent.click(row("Slides…"));
    expect(runPluginExporter).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(slides));

    await openMenu();
    fireEvent.click(row("View"));
    fireEvent.click(row("Slide Show"));
    expect(run).toHaveBeenCalledOnce();
  });

  it("runs an Edit command on what had the focus", async () => {
    const execCommand = vi.fn(() => true);
    Object.assign(document, { execCommand });
    setup();
    const field = screen.getByLabelText("field");
    field.focus();
    await openMenu();
    fireEvent.click(row("Edit"));
    fireEvent.click(row("Select All"));
    expect(execCommand).toHaveBeenCalledExactlyOnceWith("selectAll");
    expect(field).toHaveFocus();
  });

  it("has its labels on the first opening in another language", async () => {
    await i18n.changeLanguage("de");
    try {
      setup();
      fireEvent.click(screen.getByRole("button"));
      await screen.findByRole("menu", { name: "Glyph" });
      expect(row("Datei")).toBeInTheDocument();
    } finally {
      await act(() => i18n.changeLanguage("en"));
    }
  });

  it("shows the version in About", async () => {
    setup();
    await openMenu();
    fireEvent.click(row("Help"));
    fireEvent.click(row("About Glyph"));
    await waitFor(() =>
      expect(message).toHaveBeenCalledWith(expect.stringContaining("Glyph 0.0.0"), {
        title: "About Glyph",
      }),
    );
  });

  it.each(["macos", "android"] as const)("has no menu, nor a button for it, on %s", (os) => {
    vi.mocked(platform).mockReturnValue(os);
    setup();
    expect(screen.queryByRole("button")).toBeNull();
    fireEvent.keyDown(document.body, { key: "F10" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
