import { ContextMenu } from "@/components/menu/ContextMenu";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { contextMenus } from "@/lib/plugins/contextMenus";

/** The menu a plugin opened with `ctx.ui.showContextMenu`. */
export function PluginContextMenu() {
  const [menu = null] = useRegistryEntries(contextMenus);
  return <ContextMenu menu={menu} onClose={() => menu?.close()} />;
}
