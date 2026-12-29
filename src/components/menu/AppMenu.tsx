import { useTranslation } from "react-i18next";
import { useWorkspaceRoot } from "@/contexts/TabsContext";
import { type MenuEventHandlers, menuEventActions } from "@/hooks/useMenuEvents";
import { usePluginMenuEntries } from "@/hooks/usePluginMenuEntries";
import { useSettings } from "@/hooks/useSettings";
import { showAbout } from "@/lib/about";
import { formatAccelerator } from "@/lib/accelerator";
import { appMenuItems, type MenuFlags } from "@/lib/appMenu";
import type { ContextMenuPoint } from "@/lib/contextMenuPoint";
import { runEditCommand } from "@/lib/editCommands";
import { resolveBindings } from "@/lib/keybindings";
import { dropHeldKey } from "@/lib/keyboard";
import { currentPlatform } from "@/lib/platform";
import type { ExporterContribution } from "@/lib/plugins/types";
import { ContextMenu } from "./ContextMenu";

interface AppMenuProps {
  point: ContextMenuPoint;
  /** What had focus when the menu opened. */
  trigger: HTMLElement;
  restoreFocus: () => void;
  flags: MenuFlags;
  handlers: MenuEventHandlers;
  openPalette: () => void;
  runPluginExporter: (exporter: ExporterContribution) => void;
  onClose: () => void;
}

/** Every command of the native menu bar, in the menu that opens from the title bar. */
export function AppMenu({
  point,
  trigger,
  restoreFocus,
  flags,
  handlers,
  openPalette,
  runPluginExporter,
  onClose,
}: AppMenuProps) {
  const { t } = useTranslation("menu");
  const { settings } = useSettings();
  const overrides = settings.keybindings.overrides;
  const pluginEntries = usePluginMenuEntries(runPluginExporter);
  const workspaceOpen = useWorkspaceRoot() !== undefined;

  const platform = currentPlatform();
  const bindings = resolveBindings(overrides);
  const actions = menuEventActions(handlers);
  const shortcut = (accelerator?: string | null) =>
    accelerator ? formatAccelerator(accelerator, platform) : undefined;
  // The Enter that chose a row would go on to add lines to the document.
  const returnFocus = () => {
    restoreFocus();
    dropHeldKey();
  };
  const items = appMenuItems({
    flags,
    label: (key) => t(key),
    shortcut: ({ id, accelerator }) => shortcut(bindings.get(id) ?? accelerator),
    pluginItems: (menu) =>
      pluginEntries[menu].map((entry) => ({
        kind: "action",
        label: entry.label,
        shortcut: shortcut(entry.accelerator),
        disabled: entry.requiresWorkspace && !workspaceOpen,
        onSelect: () => {
          returnFocus();
          entry.run();
        },
      })),
    onSelect: ({ id, event, payload }) => {
      // First, so that a dialog the command opens hands focus back there too.
      returnFocus();
      if (id === "open-command-palette") openPalette();
      else if (payload) handlers.aiAction(payload);
      else actions[event]();
    },
    onPredefined: (command) => {
      returnFocus();
      if (command === "about") void showAbout(t);
      else runEditCommand(command, trigger);
    },
  });

  return <ContextMenu menu={{ ...point, items, trigger, label: "Glyph" }} onClose={onClose} />;
}
