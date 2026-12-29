import { createContext, useContext } from "react";
import type { GlyphPluginContext } from "@/lib/plugins/types";

/** What the cells need of the app, handed down from the plugin's `ctx`. */
export interface NotebookHost {
  t: (key: string, values?: Record<string, unknown>) => string;
  mountMarkdown: GlyphPluginContext["markdown"]["mount"];
  /** The notebook's own path: relative images in its cells resolve against it. */
  filePath?: string;
}

export const NotebookContext = createContext<NotebookHost | null>(null);

export function useNotebookHost(): NotebookHost {
  const host = useContext(NotebookContext);
  if (!host) throw new Error("a notebook cell rendered outside its notebook");
  return host;
}
