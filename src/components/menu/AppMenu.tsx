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
import { currentPlatform } from "@/lib/platform";
import type { ExporterContribution } from "@/lib/plugins/types";
import { restoreFocus } from "@/lib/restoreFocus";
import { ContextMenu } from "./ContextMenu";

interface AppMenuProps {
  point: ContextMenuPoint;
  /** What had focus when the menu opened. */
  trigger: HTMLElement;
  flags: MenuFlags;
  handlers: MenuEventHandlers;
  openPalette: () => void;
  runPluginExporter: (exporter: ExporterContribution) => void;
  onClose: () => void;
}

/** Every command of the native menu bar, in the menu that opens from the mark. */
export function AppMenu({
  point,
  trigger,
  flags,
  handlers,
  openPalette,
  runPluginExporter,
  onClose,
}: AppMenuProps) {
  // A language other than English fetches its labels on the first opening.
  const { t, ready } = useTranslation("menu");
  const { settings } = useSettings();
  const overrides = settings.keybindings.overrides;
  const pluginEntries = usePluginMenuEntries(runPluginExporter);
  const workspaceOpen = useWorkspaceRoot() !== undefined;

  const platform = currentPlatform();
  const bindings = resolveBindings(overrides);
  const actions = menuEventActions(handlers);
  const shortcut = (accelerator?: string | null) =>
    accelerator ? formatAccelerator(accelerator, platform) : undefined;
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
          restoreFocus(trigger);
          entry.run();
        },
      })),
    onSelect: ({ id, event, payload }) => {
      // First, so that a dialog the command opens hands focus back there too.
      restoreFocus(trigger);
      if (id === "open-command-palette") openPalette();
      else if (payload) handlers.aiAction(payload);
      else actions[event]();
    },
    onPredefined: (command) => {
      restoreFocus(trigger);
      if (command === "about") void showAbout(t);
      else runEditCommand(command, trigger);
    },
  });

  return ready ? (
    <ContextMenu menu={{ ...point, items, trigger, label: "Glyph" }} onClose={onClose} />
  ) : null;
}
