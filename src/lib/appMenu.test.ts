import { describe, expect, it, vi } from "vitest";
import { type MenuEventHandlers, menuEventActions } from "@/hooks/useMenuEvents";
import en from "@/locales/en/menu.json";
import {
  type AppMenuSource,
  appMenuItems,
  MENUS,
  type MenuEntry,
  type MenuFlags,
  type MenuItemEntry,
} from "./appMenu";
import { BINDABLE_COMMANDS } from "./bindableCommands";
import type { ContextMenuActionItem, ContextMenuItem } from "./contextMenuItems";

const NO_FLAGS: MenuFlags = {
  hasTab: false,
  hasFile: false,
  hasContent: false,
  hasWorkspace: false,
  aiConfigured: false,
  ttsAvailable: false,
  hasDirty: false,
  autoSave: false,
  canShareLink: false,
};

function source(over: Partial<AppMenuSource> = {}): AppMenuSource {
  return {
    flags: NO_FLAGS,
    label: (key) => en[key as keyof typeof en],
    shortcut: () => undefined,
    pluginItems: () => [],
    onSelect: vi.fn(),
    onPredefined: vi.fn(),
    ...over,
  };
}

function flatten(entries: readonly MenuEntry[]): MenuEntry[] {
  return entries.flatMap((entry) => ("items" in entry ? [entry, ...flatten(entry.items)] : entry));
}
const definedItems = flatten(MENUS).filter((entry): entry is MenuItemEntry => "id" in entry);

function flattenItems(items: ContextMenuItem[]): ContextMenuItem[] {
  return items.flatMap((item) =>
    item.kind === "submenu" ? [item, ...flattenItems(item.items)] : item,
  );
}
function action(items: ContextMenuItem[], label: string): ContextMenuActionItem {
  const found = flattenItems(items).find((item) => item.kind === "action" && item.label === label);
  if (found?.kind !== "action") throw new Error(`no item ${label}`);
  return found;
}

describe("the menu definition", () => {
  it("offers every command of the native menu in the app menu", () => {
    const labels = flattenItems(appMenuItems(source())).flatMap((item) =>
      item.kind === "action" ? item.label : [],
    );
    const ids = new Set(definedItems.map((entry) => entry.id));
    for (const id of ids) {
      const entry = definedItems.find((item) => item.id === id) as MenuItemEntry;
      expect(labels, id).toContain(en[entry.label as keyof typeof en]);
    }
    expect(labels).toHaveLength(new Set(labels).size);
  });

  it("names a label, an event and a shortcut that exist", () => {
    // The palette and the AI actions have listeners of their own.
    const elsewhere = ["menu-open-command-palette", "menu-ai-action"];
    const events = [...Object.keys(menuEventActions({} as MenuEventHandlers)), ...elsewhere];
    for (const entry of definedItems) {
      expect(en, entry.id).toHaveProperty(entry.label);
      expect(events, entry.id).toContain(entry.event);
      const command = BINDABLE_COMMANDS.find(({ id }) => id === entry.id);
      expect(entry.accelerator, entry.id).toBe(command?.defaultAccelerator);
      if (command) expect(entry.event, entry.id).toBe(command.event);
      // Saving a clean document does nothing, so its shortcut always runs.
      if (command && command.id !== "save") {
        expect(command.enabled, entry.id).toEqual(entry.enabled);
      }
    }
  });

  it("lists every shortcut that claims to be in the menu", () => {
    const ids = definedItems.map((entry) => entry.id);
    for (const command of BINDABLE_COMMANDS) {
      expect(ids.includes(command.id), command.id).toBe(command.nativeMenu);
    }
  });
});

describe("appMenuItems", () => {
  it("leaves out what only macOS has", () => {
    const items = appMenuItems(source());
    expect(items.map((item) => item.kind === "submenu" && item.label)).toEqual([
      "File",
      "Edit",
      "View",
      "AI",
      "Help",
    ]);
    // About, and no Quit, Services or Hide.
    expect(action(items, "About Glyph")).toBeDefined();
  });

  it("enables an item once every flag it names is set", () => {
    const flags = { ...NO_FLAGS, aiConfigured: true };
    const summarize = () => action(appMenuItems(source({ flags })), "Summarize Document");
    expect(summarize().disabled).toBe(true);
    flags.hasContent = true;
    expect(summarize().disabled).toBe(false);
    expect(action(appMenuItems(source()), "Open…").disabled).toBe(false);
  });

  it("checks Auto Save while it is on, and makes nothing else a check item", () => {
    const items = appMenuItems(source({ flags: { ...NO_FLAGS, autoSave: true } }));
    expect(action(items, "Auto Save").checked).toBe(true);
    expect(action(appMenuItems(source()), "Auto Save").checked).toBe(false);
    expect(action(items, "Save").checked).toBeUndefined();
  });

  it("puts plugin items in their menu, and disables exporters without a document", () => {
    const pluginItems = (menu: string): ContextMenuItem[] => [
      { kind: "action", label: `from ${menu}`, onSelect: vi.fn() },
    ];
    const items = appMenuItems(source({ pluginItems }));
    const [file, , view] = items;
    if (file.kind !== "submenu" || view.kind !== "submenu") throw new Error("no menus");
    expect(action(file.items, "from file").disabled).toBeUndefined();
    expect(action(view.items, "from view").disabled).toBeUndefined();
    expect(action(file.items, "from export").disabled).toBe(true);

    const open = appMenuItems(source({ pluginItems, flags: { ...NO_FLAGS, hasFile: true } }));
    expect(action(open, "from export").disabled).toBeUndefined();
  });

  it("runs the entry it was picked for", () => {
    const onSelect = vi.fn();
    const onPredefined = vi.fn();
    const items = appMenuItems(source({ onSelect, onPredefined }));
    action(items, "Explain Document").onSelect();
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ payload: "explain" }));
    action(items, "Paste").onSelect();
    expect(onPredefined).toHaveBeenCalledWith("paste");
  });
});
