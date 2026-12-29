import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { useSettings } from "@/hooks/useSettings";
import type { PluginMenu } from "@/lib/appMenu";
import { resolveBindings } from "@/lib/keybindings";
import {
  isMenuCommand,
  pluginBindableCommands,
  pluginBindingId,
} from "@/lib/plugins/commandBindings";
import { contributionKey } from "@/lib/plugins/contributionKey";
import type { ExporterContribution } from "@/lib/plugins/types";

/** One plugin contribution as a menu lists it. */
export interface PluginMenuEntry {
  /** The plugin and contribution id. */
  key: string;
  label: string;
  accelerator: string | null;
  requiresWorkspace: boolean;
  run: () => void;
}

/** What plugins add to each menu: exporters under File > Export, and commands
 *  under File or View as their `menu` names. */
export function usePluginMenuEntries(
  runPluginExporter: (exporter: ExporterContribution) => void,
): Record<PluginMenu, PluginMenuEntry[]> {
  const { t } = useTranslation("commands");
  const { settings } = useSettings();
  const overrides = settings.keybindings.overrides;
  const plugins = usePluginsOptional();
  const exporters = useRegistryEntries(plugins?.exporters ?? null);
  const commands = useRegistryEntries(plugins?.commands ?? null);

  return useMemo(() => {
    const menuCommands = commands.filter(isMenuCommand);
    const resolved = resolveBindings(overrides, pluginBindableCommands(menuCommands));
    const entriesFor = (menu: "file" | "view") =>
      menuCommands
        .filter((command) => command.menu === menu)
        .map((command) => ({
          key: contributionKey(command),
          label: command.title,
          accelerator: resolved.get(pluginBindingId(command)) ?? null,
          requiresWorkspace: command.when === "workspace",
          run: () => void command.run(),
        }));
    return {
      export: exporters.map((exporter) => ({
        key: contributionKey(exporter),
        label: t("exportMenuItem", { label: exporter.label }),
        accelerator: null,
        requiresWorkspace: false,
        run: () => runPluginExporter(exporter),
      })),
      view: entriesFor("view"),
      file: entriesFor("file"),
    };
  }, [exporters, commands, overrides, t, runPluginExporter]);
}
