import type { ContextMenuItem } from "@/lib/contextMenuItems";
import menus from "../../src-tauri/menu.json";

// The app menu as the page draws it on Windows and Linux. `menu.json` is also
// what the native macOS menu is built from (src-tauri/src/menu_definition.rs).

/** What the menus' enabled and checked states hang on. */
export interface MenuFlags {
  hasTab: boolean;
  hasFile: boolean;
  hasContent: boolean;
  /** A folder workspace is open, so workspace-wide commands (search, the
   *  plugin commands that ask for one) make sense. */
  hasWorkspace: boolean;
  aiConfigured: boolean;
  ttsAvailable: boolean;
  hasDirty: boolean;
  autoSave: boolean;
  /** The active tab can open in the web viewer (`canShareLink`). */
  canShareLink: boolean;
}

/** Where plugins add entries: File, View, and File > Export. */
export type PluginMenu = "export" | "file" | "view";

export interface MenuItemEntry {
  id: string;
  label: string;
  accelerator?: string;
  event: string;
  payload?: string;
  enabled?: (keyof MenuFlags)[];
  checked?: keyof MenuFlags;
  on?: "macos" | "app";
}

export type MenuEntry =
  | MenuItemEntry
  | { label: string; items: MenuEntry[]; on?: "macos" | "app" }
  | { plugins: PluginMenu; enabled?: (keyof MenuFlags)[]; on?: "macos" | "app" }
  | { predefined: string; on?: "macos" | "app" };

export const MENUS = menus as MenuEntry[];

/** What the platform supplies in the native menu and the page does itself. */
export type PredefinedCommand = "about" | "cut" | "copy" | "paste" | "selectAll";

export interface AppMenuSource {
  flags: MenuFlags;
  label: (key: string) => string;
  /** The item's shortcut, as the platform writes it. */
  shortcut: (entry: MenuItemEntry) => string | undefined;
  pluginItems: (menu: PluginMenu) => ContextMenuItem[];
  onSelect: (entry: MenuItemEntry) => void;
  onPredefined: (command: PredefinedCommand) => void;
}

const EDIT_SHORTCUTS: Record<string, string> = {
  cut: "Ctrl+X",
  copy: "Ctrl+C",
  paste: "Ctrl+V",
  selectAll: "Ctrl+A",
};

/** The items of the in-app menu: every entry but the ones only macOS has. */
export function appMenuItems(
  source: AppMenuSource,
  entries: readonly MenuEntry[] = MENUS,
): ContextMenuItem[] {
  const { flags, label } = source;
  const isEnabled = (required: (keyof MenuFlags)[] = []) => required.every((flag) => flags[flag]);

  return entries
    .filter((entry) => entry.on !== "macos")
    .flatMap((entry): ContextMenuItem[] => {
      if ("plugins" in entry) {
        const items = source.pluginItems(entry.plugins);
        if (items.length === 0) return [];
        const disabled = !isEnabled(entry.enabled);
        return [
          { kind: "separator" },
          ...items.map((item) =>
            item.kind === "action" && disabled ? { ...item, disabled } : item,
          ),
        ];
      }
      if ("items" in entry) {
        const items = appMenuItems(source, entry.items);
        return [{ kind: "submenu", label: label(entry.label), items }];
      }
      if ("predefined" in entry) {
        if (entry.predefined === "separator") return [{ kind: "separator" }];
        const command = entry.predefined as PredefinedCommand;
        return [
          {
            kind: "action",
            label: label(command),
            shortcut: EDIT_SHORTCUTS[command],
            onSelect: () => source.onPredefined(command),
          },
        ];
      }
      return [
        {
          kind: "action",
          label: label(entry.label),
          shortcut: source.shortcut(entry),
          disabled: !isEnabled(entry.enabled),
          checked: entry.checked && flags[entry.checked],
          onSelect: () => source.onSelect(entry),
        },
      ];
    });
}
