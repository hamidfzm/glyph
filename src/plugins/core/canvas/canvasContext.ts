import { createContext, useContext } from "react";
import type { GlyphPluginContext } from "@/lib/plugins/types";

/** What the board needs of the app, handed down from the plugin's `ctx`. */
export interface CanvasHost {
  t: (key: string, values?: Record<string, unknown>) => string;
  mountMarkdown: GlyphPluginContext["markdown"]["mount"];
  imageUrl: GlyphPluginContext["documents"]["imageUrl"];
  openFile: (path: string) => void;
  openExternal: (url: string) => void;
  showContextMenu: GlyphPluginContext["ui"]["showContextMenu"];
  /** The canvas's own path: what its cards refer to is relative to its folder. */
  filePath: string;
  workspaceRoot: string | null;
  /**
   * What ends each edit still open in a text field and commits it. The view's
   * cleanup runs these: by the time React unmounts the field, the app takes no
   * more commits.
   */
  openEdits: Set<() => void>;
  /** What was being typed had nowhere to go: its card is gone, or the file is no canvas any more. */
  onTextLost: (text: string) => void;
}

export const CanvasContext = createContext<CanvasHost | null>(null);

export function useCanvasHost(): CanvasHost {
  const host = useContext(CanvasContext);
  /* v8 ignore next -- defensive: every part is drawn inside CanvasBoard */
  if (!host) throw new Error("a canvas part rendered outside its board");
  return host;
}
