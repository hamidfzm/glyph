import { useSyncExternalStore } from "react";
import type { I18nApi, UiRegistryApi } from "@/lib/plugins/types";
import { GraphView } from "./GraphView";
import type { GraphStore } from "./graphStore";
import type { ZoomTarget } from "./useGraphZoomCommands";
import { useLanguageVersion } from "./useLanguageVersion";

interface GraphTabProps {
  store: GraphStore;
  /** One of the plugin's strings, in the app's current language. */
  t: (key: string) => string;
  i18n: Pick<I18nApi, "onLanguageChange">;
  onOpenFile: (path: string) => void;
  onThemeChange: UiRegistryApi["onThemeChange"];
  zoomTarget: ZoomTarget;
}

/** What the graph tab shows: the open workspace's graph, kept current. */
export function GraphTab({ store, t, i18n, onOpenFile, onThemeChange, zoomTarget }: GraphTabProps) {
  const { root, graph } = useSyncExternalStore(store.subscribe, store.get);
  // `t` answers in the language of the moment, so a switch only has to render again.
  useLanguageVersion(i18n);

  if (!graph) return null;

  // Keyed by workspace: the view's hooks seed from `persistKey` once, so another
  // workspace gets a view of its own rather than a new key under the old one.
  return (
    <GraphView
      key={root ?? ""}
      graph={graph}
      persistKey={root ?? undefined}
      t={t}
      onOpenFile={onOpenFile}
      onThemeChange={onThemeChange}
      zoomTarget={zoomTarget}
    />
  );
}
