import type { Extension } from "@codemirror/state";
import { EditorView, type KeyBinding, showPanel } from "@codemirror/view";
import type { EditorKeymap } from "./settings";

export interface KeymapExtensions {
  /** Extensions that must precede the editor's other keymaps. Vim installs its
   *  modal handler here so it has the highest precedence. */
  leading: Extension[];
  /** Extra key bindings merged into the editor's main keymap (VSCode preset). */
  extraKeys: readonly KeyBinding[];
}

// "default" adds nothing (Glyph's built-in bindings stay as-is).
export const DEFAULT_KEYMAP: KeymapExtensions = { leading: [], extraKeys: [] };

// Imported on demand so the default preset keeps both keymaps out of the editor chunk.
async function importKeymap(preset: EditorKeymap): Promise<KeymapExtensions> {
  if (preset === "vim") {
    const { vim } = await import("./vimKeymap");
    return { leading: [vim()], extraKeys: [] };
  }
  if (preset === "vscode") {
    const { vscodeKeymap } = await import("./vscodeKeymap");
    return { leading: [], extraKeys: vscodeKeymap };
  }
  return DEFAULT_KEYMAP;
}

// Shared, so every editor and every return to a preset get the same extensions
// and build their view once; a failed load is dropped so the next one retries.
const loads = new Map<EditorKeymap, Promise<KeymapExtensions>>();

/** Resolve a keymap preset into the CodeMirror pieces the editor needs to add. */
export function loadEditorKeymap(preset: EditorKeymap): Promise<KeymapExtensions> {
  let load = loads.get(preset);
  if (load === undefined) {
    load = importKeymap(preset).catch((error: unknown) => {
      loads.delete(preset);
      throw error;
    });
    loads.set(preset, load);
  }
  return load;
}

// Styled here rather than in editor.css, which loads at startup.
const noticeTheme = EditorView.baseTheme({
  ".cm-keymap-notice": {
    padding: "6px 8px",
    fontSize: "13px",
    fontFamily: "var(--glyph-font, system-ui, -apple-system, sans-serif)",
    color: "var(--color-text-secondary)",
  },
});

/** A line across the top of the editor saying the chosen keymap is not in use. */
export function keymapNoticePanel(text: string): Extension {
  const panel = showPanel.of(() => {
    const dom = document.createElement("div");
    dom.className = "cm-keymap-notice";
    dom.setAttribute("role", "status");
    dom.textContent = text;
    return { dom, top: true };
  });
  return [noticeTheme, panel];
}
