import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import { useWorkspaceRoot } from "@/contexts/TabsContext";
import { type PluginMenuEntry, usePluginMenuEntries } from "@/hooks/usePluginMenuEntries";
import type { PluginMenu } from "@/lib/appMenu";
import { currentPlatform, isMac } from "@/lib/platform";
import type { ExporterContribution } from "@/lib/plugins/types";
import { subscribe } from "@/lib/tauriEvent";

interface PluginMenuItemEvent {
  menu: PluginMenu;
  key: string;
}

const listed = (entries: PluginMenuEntry[]) => entries.map(({ run, ...entry }) => entry);

/**
 * List what plugins add in the native macOS menu, and run it when picked.
 * Items are keyed by plugin and contribution id, not position: a menu that lags
 * the registries (a refused entry, another window's list on the shared menu)
 * can then only run the contribution it names, or nothing.
 */
export function usePluginMenuItems(
  runPluginExporter: (exporter: ExporterContribution) => void,
): void {
  const entries = usePluginMenuEntries(runPluginExporter);
  const workspaceOpen = useWorkspaceRoot() !== undefined;

  useEffect(() => {
    // Only macOS has a native menu, or a set_plugin_menu_items command.
    if (!isMac(currentPlatform())) return;
    invoke<number>("set_plugin_menu_items", {
      entries: {
        export: listed(entries.export),
        view: listed(entries.view),
        file: listed(entries.file),
      },
    })
      .then((refused) => {
        if (refused > 0) console.error(`${refused} plugin menu entries were refused`);
      })
      .catch((err) => console.error("Failed to list plugin menu items:", err));
  }, [entries]);

  useEffect(
    () =>
      subscribe<PluginMenuItemEvent>("menu-plugin-item", ({ payload }) => {
        const entry = entries[payload.menu].find(({ key }) => key === payload.key);
        if (entry && (!entry.requiresWorkspace || workspaceOpen)) entry.run();
      }),
    [entries, workspaceOpen],
  );
}
