import { useEffect, useState } from "react";
import { DEFAULT_KEYMAP, type KeymapExtensions, loadEditorKeymap } from "@/lib/editorKeymap";
import type { EditorKeymap } from "@/lib/settings";

export interface EditorKeymapState {
  /** Null while the vim or VS Code keymap loads. */
  extensions: KeymapExtensions | null;
  /** The preset could not load, so `extensions` holds the default keymap. */
  unavailable: boolean;
}

interface LoadedKeymap {
  preset: EditorKeymap;
  state: EditorKeymapState;
}

const LOADING: EditorKeymapState = { extensions: null, unavailable: false };
const DEFAULT: EditorKeymapState = { extensions: DEFAULT_KEYMAP, unavailable: false };

export function useEditorKeymap(preset: EditorKeymap): EditorKeymapState {
  const [loaded, setLoaded] = useState<LoadedKeymap | null>(null);
  // Dropped as the preset changes: back on it, an old failure must not show while it retries.
  if (loaded !== null && loaded.preset !== preset) setLoaded(null);

  useEffect(() => {
    if (preset === "default") return;
    let isCurrent = true;
    loadEditorKeymap(preset).then(
      (extensions) => {
        if (isCurrent) setLoaded({ preset, state: { extensions, unavailable: false } });
      },
      (error: unknown) => {
        console.error(`The ${preset} keymap failed to load:`, error);
        if (isCurrent)
          setLoaded({ preset, state: { extensions: DEFAULT_KEYMAP, unavailable: true } });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [preset]);

  if (preset === "default") return DEFAULT;
  if (loaded?.preset !== preset) return LOADING;
  return loaded.state;
}
