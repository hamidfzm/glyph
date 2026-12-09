import { useEffect, useState } from "react";
import { DEFAULT_KEYMAP, type KeymapExtensions, loadEditorKeymap } from "@/lib/editorKeymap";
import type { EditorKeymap } from "@/lib/settings";

interface LoadedKeymap {
  preset: EditorKeymap;
  extensions: KeymapExtensions;
}

/** The preset's keymap extensions, or null while the vim or VS Code keymap loads. */
export function useEditorKeymap(preset: EditorKeymap): KeymapExtensions | null {
  const [loaded, setLoaded] = useState<LoadedKeymap | null>(null);

  useEffect(() => {
    if (preset === "default") return;
    let isCurrent = true;
    void loadEditorKeymap(preset).then((extensions) => {
      if (isCurrent) setLoaded({ preset, extensions });
    });
    return () => {
      isCurrent = false;
    };
  }, [preset]);

  if (preset === "default") return DEFAULT_KEYMAP;
  if (loaded?.preset !== preset) return null;
  return loaded.extensions;
}
