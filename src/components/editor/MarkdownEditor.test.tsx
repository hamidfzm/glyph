import type { EditorView } from "@codemirror/view";
import { render, screen, waitFor } from "@testing-library/react";
import { act, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { i18n } from "@/lib/i18n";
import { DEFAULT_SETTINGS, type EditorKeymap, type Settings } from "@/lib/settings";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { expectConsole } from "@/test/consoleGuard";

vi.mock("@/contexts/TabsContext", () => ({ useWorkspaceRoot: () => undefined }));

const { buildSpellcheck } = vi.hoisted(() => ({ buildSpellcheck: vi.fn(() => []) }));
vi.mock("@/lib/spellcheck/spellcheckExtension", () => ({ buildSpellcheck }));

// Presets listed here fail to load, as a keymap chunk that cannot be read would.
const { failingKeymaps } = vi.hoisted(() => ({ failingKeymaps: new Set<EditorKeymap>() }));
vi.mock("@/lib/editorKeymap", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/editorKeymap")>();
  return {
    ...actual,
    loadEditorKeymap: (preset: EditorKeymap) =>
      failingKeymaps.has(preset)
        ? Promise.reject(new Error("chunk failed"))
        : actual.loadEditorKeymap(preset),
  };
});

import { MarkdownEditor } from "./MarkdownEditor";

function settingsWith(spellCheck: boolean, spellCheckLanguages: string[] = ["en"]): Settings {
  return {
    ...DEFAULT_SETTINGS,
    editor: { ...DEFAULT_SETTINGS.editor, spellCheck, spellCheckLanguages },
  };
}

function settingsWithKeymap(keymap: Settings["editor"]["keymap"]): Settings {
  return { ...DEFAULT_SETTINGS, editor: { ...DEFAULT_SETTINGS.editor, spellCheck: false, keymap } };
}

function contextValue(settings: Settings): SettingsContextValue {
  return {
    settings,
    updateSettings: vi.fn(),
    resetSettings: vi.fn(),
    flushSettings: async () => true,
    loaded: true,
  };
}

function wrapper(settings: Settings) {
  const value = contextValue(settings);
  return ({ children }: { children: ReactNode }) => (
    <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
  );
}

// One provider across rerenders, so a settings change reaches the mounted editor.
function withSettings(settings: Settings, editor: ReactNode) {
  return (
    <SettingsContext.Provider value={contextValue(settings)}>{editor}</SettingsContext.Provider>
  );
}

const defaultProps = { content: "text", onChange: vi.fn() };

afterEach(() => {
  buildSpellcheck.mockClear();
  failingKeymaps.clear();
});

describe("MarkdownEditor spell-check wiring", () => {
  it("builds the spell-check extension for the enabled languages", () => {
    render(<MarkdownEditor {...defaultProps} content="helo world" />, {
      wrapper: wrapper(settingsWith(true, ["en", "fa"])),
    });
    expect(buildSpellcheck).toHaveBeenCalledWith(["en", "fa"], expect.any(Function));
  });

  it("does not build the spell-check extension when disabled", () => {
    render(<MarkdownEditor {...defaultProps} content="helo world" />, {
      wrapper: wrapper(settingsWith(false)),
    });
    expect(buildSpellcheck).not.toHaveBeenCalled();
  });

  it("reconfigures spell check in place when the setting toggles on", () => {
    const tree = (settings: Settings) =>
      withSettings(settings, <MarkdownEditor {...defaultProps} content="helo world" />);
    const { rerender } = render(tree(settingsWith(false)));
    expect(buildSpellcheck).not.toHaveBeenCalled();

    // Same editor instance, spell check flipped on: the reconfigure effect runs
    // without a remount (mount effect is keyed on keymap only).
    rerender(tree(settingsWith(true)));
    expect(buildSpellcheck).toHaveBeenCalledWith(["en"], expect.any(Function));
  });

  it("reconfigures when the enabled language set changes", () => {
    const tree = (settings: Settings) =>
      withSettings(settings, <MarkdownEditor {...defaultProps} content="helo world" />);
    const { rerender } = render(tree(settingsWith(true, ["en"])));
    buildSpellcheck.mockClear();

    // A fresh array with the same contents must not reconfigure...
    rerender(tree(settingsWith(true, ["en"])));
    expect(buildSpellcheck).not.toHaveBeenCalled();

    // ...but a real set change must.
    rerender(tree(settingsWith(true, ["en", "fa"])));
    expect(buildSpellcheck).toHaveBeenCalledWith(["en", "fa"], expect.any(Function));
  });
});

describe("MarkdownEditor external content sync", () => {
  const doc = (container: HTMLElement) => container.querySelector(".cm-content")?.textContent;

  it("pushes a new content prop into the document without reporting it back", () => {
    // The prop is the caller's own text, so echoing it through onChange makes
    // the editor and the caller's state chase each other: React counts the
    // nested updates and throws "Maximum update depth exceeded".
    const onChange = vi.fn();
    const tree = (content: string) => <MarkdownEditor content={content} onChange={onChange} />;
    const { container, rerender } = render(tree("first"), {
      wrapper: wrapper(settingsWith(false)),
    });

    act(() => rerender(tree("second")));

    expect(doc(container)).toBe("second");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("reports an edit made in the editor", () => {
    const onChange = vi.fn();
    const onViewReady = vi.fn();
    render(<MarkdownEditor content="first" onChange={onChange} onViewReady={onViewReady} />, {
      wrapper: wrapper(settingsWith(false)),
    });
    const view: EditorView = onViewReady.mock.calls[0][0];

    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: " edit" } }));

    expect(onChange).toHaveBeenCalledWith("first edit");
  });
});

// The vim and VS Code keymaps are real dynamic imports here.
describe("MarkdownEditor keymap presets", { timeout: CHUNK_LOAD_TIMEOUT_MS }, () => {
  const editor = (container: HTMLElement) => container.querySelector(".cm-editor");
  // Vim marks its active mode on the scroller.
  const inVimMode = (container: HTMLElement) =>
    container.querySelector(".cm-scroller")?.classList.contains("cm-vimMode");

  it("creates the editor once the vim keymap has loaded, already in vim mode", async () => {
    const { container } = render(<MarkdownEditor {...defaultProps} />, {
      wrapper: wrapper(settingsWithKeymap("vim")),
    });
    expect(editor(container)).toBeNull();

    await waitFor(() => expect(editor(container)).not.toBeNull(), {
      timeout: CHUNK_LOAD_TIMEOUT_MS,
    });
    expect(inVimMode(container)).toBe(true);
  });

  it("creates the editor at once for the default keymap", () => {
    const { container } = render(<MarkdownEditor {...defaultProps} />, {
      wrapper: wrapper(settingsWithKeymap("default")),
    });
    expect(editor(container)).not.toBeNull();
    expect(inVimMode(container)).toBe(false);
  });

  const tree = (keymap: EditorKeymap) =>
    withSettings(settingsWithKeymap(keymap), <MarkdownEditor {...defaultProps} />);

  it("rebuilds the editor in the new keymap when the preset changes", async () => {
    const { container, rerender } = render(tree("vim"));
    await waitFor(() => expect(inVimMode(container)).toBe(true), {
      timeout: CHUNK_LOAD_TIMEOUT_MS,
    });

    rerender(tree("default"));
    expect(inVimMode(container)).toBe(false);
    expect(container.querySelector(".cm-content")?.textContent).toBe("text");

    rerender(tree("vim"));
    await waitFor(() => expect(inVimMode(container)).toBe(true), {
      timeout: CHUNK_LOAD_TIMEOUT_MS,
    });
  });

  it("opens with the default keys and says so when the vim keymap cannot load", async () => {
    expectConsole(/The vim keymap failed to load/);
    failingKeymaps.add("vim");
    const { container } = render(tree("vim"));

    const notice = await screen.findByRole("status");
    expect(notice).toHaveTextContent(
      "The Vim keymap could not load, so the editor is using the default keys.",
    );
    // Split view prints the live editor pane.
    expect(notice).toHaveAttribute("data-print-hide", "true");
    expect(editor(container)).not.toBeNull();
    expect(inVimMode(container)).toBe(false);
  });

  it("names the VS Code keymap when it cannot load", async () => {
    expectConsole(/The vscode keymap failed to load/);
    failingKeymaps.add("vscode");
    render(tree("vscode"));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "The VSCode keymap could not load, so the editor is using the default keys.",
    );
  });

  it("drops the notice when the setting moves to a keymap that loads", async () => {
    expectConsole(/The vim keymap failed to load/);
    failingKeymaps.add("vim");
    const { rerender } = render(tree("vim"));
    await screen.findByRole("status");

    rerender(tree("default"));
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("MarkdownEditor find and replace", () => {
  afterEach(async () => {
    await act(async () => {
      await i18n.changeLanguage("en");
    });
  });

  function renderEditor(searchOpen: boolean, onSearchClose = vi.fn()) {
    const tree = (open: boolean) => (
      <MarkdownEditor
        {...defaultProps}
        content="cat cat"
        searchOpen={open}
        onSearchClose={onSearchClose}
      />
    );
    const view = render(tree(searchOpen), { wrapper: wrapper(settingsWith(false)) });
    return { ...view, setOpen: (open: boolean) => view.rerender(tree(open)) };
  }

  const panel = (container: HTMLElement) => container.querySelector(".cm-panel.cm-search");

  it("keeps the panel closed until search is opened", () => {
    const { container } = renderEditor(false);
    expect(panel(container)).toBeNull();
  });

  it("opens the panel with find and replace fields when search opens", () => {
    const { container, setOpen } = renderEditor(false);
    act(() => setOpen(true));

    const found = panel(container);
    expect(found).not.toBeNull();
    expect(found?.querySelector("input[main-field]")).not.toBeNull();
    expect(found?.querySelector("button[name=replace]")).not.toBeNull();
    expect(found?.querySelector("button[name=replaceAll]")).not.toBeNull();
  });

  it("closes the panel again when search closes", () => {
    const { container, setOpen } = renderEditor(true);
    expect(panel(container)).not.toBeNull();

    act(() => setOpen(false));
    expect(panel(container)).toBeNull();
  });

  it("reports back when the panel is dismissed from inside", () => {
    const onSearchClose = vi.fn();
    const { container } = renderEditor(true, onSearchClose);

    act(() => {
      container.querySelector<HTMLButtonElement>(".cm-panel.cm-search button[name=close]")?.click();
    });
    expect(onSearchClose).toHaveBeenCalled();
  });

  // A keymap change rebuilds the EditorView, which drops the panel; the parent
  // still believes search is open, so the panel has to be restored or Find
  // becomes a permanent no-op for that tab.
  it("restores the panel after a keymap change rebuilds the editor", {
    timeout: CHUNK_LOAD_TIMEOUT_MS,
  }, async () => {
    const tree = (settings: Settings) =>
      withSettings(
        settings,
        <MarkdownEditor {...defaultProps} content="cat cat" searchOpen onSearchClose={vi.fn()} />,
      );
    const { container, rerender } = render(tree(settingsWithKeymap("default")));
    expect(panel(container)).not.toBeNull();

    act(() => rerender(tree(settingsWithKeymap("vscode"))));
    await waitFor(() => expect(panel(container)).not.toBeNull(), {
      timeout: CHUNK_LOAD_TIMEOUT_MS,
    });
  });

  it("labels the panel in the active locale", async () => {
    const { container } = renderEditor(true);
    expect(container.querySelector<HTMLInputElement>("input[main-field]")?.placeholder).toBe(
      "Find",
    );

    // Reconfigured in place: the panel is relabelled without remounting.
    await act(async () => {
      await i18n.changeLanguage("de");
    });
    expect(container.querySelector<HTMLInputElement>("input[main-field]")?.placeholder).toBe(
      "Suchen",
    );
  });
});
