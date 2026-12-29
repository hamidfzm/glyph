import { useEffect } from "react";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useZoomApi } from "@/contexts/ZoomContext";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { findTabView } from "@/lib/plugins/tabViews";
import type { PluginTab } from "@/lib/tabs";
import { PluginMountSlot } from "./PluginMountSlot";

/**
 * The body of a plugin tab: its view, mounted to fill the content area, with
 * the View menu's zoom commands routed to it while it is in front. Empty while
 * the view is not registered (its plugin is still loading).
 */
export function PluginTabView({ tab }: { tab: PluginTab }) {
  const views = useRegistryEntries(usePluginsOptional()?.tabViews);
  const view = findTabView(views, tab.view);
  const zoom = view?.zoom;
  const zoomApi = useZoomApi();

  useEffect(() => {
    if (!zoom || !zoomApi) return;
    zoomApi.registerTarget({ zoomIn: zoom.in, zoomOut: zoom.out, zoomReset: zoom.reset });
    return () => zoomApi.registerTarget(null);
  }, [zoom, zoomApi]);

  if (!view) return null;
  return (
    // Keyed by root so another workspace gets a fresh mount of the view.
    <PluginMountSlot
      key={tab.root}
      contribution={view}
      className="markdown-host flex min-w-0 flex-1"
    />
  );
}
