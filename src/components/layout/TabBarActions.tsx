import { useTranslation } from "react-i18next";
import { CommandPaletteIcon } from "@/components/icons/CommandPaletteIcon";
import { PluginIcon } from "@/components/plugins/PluginIcon";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useTabsContext } from "@/contexts/TabsContext";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { actionBarCommands, pluginBindingId } from "@/lib/plugins/commandBindings";
import { ActionBarButton } from "./ActionBarButton";

interface TabBarActionsProps {
  onOpenPalette: () => void;
}

// Shown on every platform: mobile has neither the shortcut nor the native menu,
// and on desktop the buttons are what tells a user the features exist at all.
export function TabBarActions({ onOpenPalette }: TabBarActionsProps) {
  const { t } = useTranslation("common");
  const { workspace } = useTabsContext();
  const commands = useRegistryEntries(usePluginsOptional()?.commands);

  return (
    <div className="mode-toggle">
      <ActionBarButton
        onClick={onOpenPalette}
        label={t("tabBar.commandPalette")}
        command="open-command-palette"
      >
        <CommandPaletteIcon />
      </ActionBarButton>
      {actionBarCommands(commands, workspace !== null).map((command) => (
        <ActionBarButton
          key={pluginBindingId(command)}
          onClick={() => void command.run()}
          label={command.title}
          command={pluginBindingId(command)}
        >
          <PluginIcon svg={command.icon} />
        </ActionBarButton>
      ))}
    </div>
  );
}
