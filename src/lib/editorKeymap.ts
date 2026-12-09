import type { Extension } from "@codemirror/state";
import type { KeyBinding } from "@codemirror/view";
import type { EditorKeymap } from "./settings";
import { captureException } from "./telemetry";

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
    const { vim } = await import("@replit/codemirror-vim");
    return { leading: [vim()], extraKeys: [] };
  }
  if (preset === "vscode") {
    const { vscodeKeymap } = await import("@replit/codemirror-vscode-keymap");
    return { leading: [], extraKeys: vscodeKeymap };
  }
  return DEFAULT_KEYMAP;
}

// Cached so a remount gets the same extensions back instead of rebuilding the
// editor a second time; a failed load is dropped so the next mount retries.
const loads = new Map<EditorKeymap, Promise<KeymapExtensions>>();

/** Resolve a keymap preset into the CodeMirror pieces the editor needs to add. */
export function loadEditorKeymap(preset: EditorKeymap): Promise<KeymapExtensions> {
  let load = loads.get(preset);
  if (load === undefined) {
    load = importKeymap(preset).catch((error: unknown) => {
      loads.delete(preset);
      captureException(error);
      // A chunk that cannot load must not keep the editor from opening.
      return DEFAULT_KEYMAP;
    });
    loads.set(preset, load);
  }
  return load;
}
