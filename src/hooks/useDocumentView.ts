import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { useSettings } from "@/hooks/useSettings";
import { isCanvasFile } from "@/lib/canvasExtensions";
import { isNotebookFile } from "@/lib/notebookExtensions";
import { documentViewFor, documentViews } from "@/lib/plugins/documentViews";
import type { DocumentViewEntry } from "@/lib/plugins/types";

export interface DocumentViewState {
  /** The plugin view that draws the file, if one is registered. */
  view: DocumentViewEntry | undefined;
  /** The file never opens in the text editor: a plugin draws it, or it is a notebook. */
  ownPane: boolean;
  /** The plugin that draws the file is still starting with the app. */
  pending: boolean;
}

/** How the file at `path` shows in a tab, following plugins as they come and go. */
export function useDocumentView(path: string | null): DocumentViewState {
  const views = useRegistryEntries(documentViews);
  const pluginsStarting = usePluginsOptional()?.initialLoadDone === false;
  const { notebook: notebookOn, canvas: canvasOn } = useSettings().settings.corePlugins;

  if (path === null) return { view: undefined, ownPane: false, pending: false };
  const view = documentViewFor(path, views);
  const notebook = isNotebookFile(path);
  return {
    view,
    ownPane: view !== undefined || notebook,
    // Their JSON can run to megabytes: highlighting it only to throw it away
    // would stall the launch, and a headless export could snapshot it.
    pending:
      !view && pluginsStarting && ((notebook && notebookOn) || (canvasOn && isCanvasFile(path))),
  };
}
