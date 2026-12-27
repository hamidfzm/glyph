import type { Disposer } from "./disposer";
import { createRegistry } from "./registry";
import type { ContextMenuContribution, MenuActionItem, MenuItem } from "./types";

export interface OpenContextMenu extends ContextMenuContribution {
  /** Removes the menu; the app calls it when the user picks an item or dismisses it. */
  close: Disposer;
}

/** The open plugin menu: at most one entry. */
export const contextMenus = createRegistry<OpenContextMenu>();

function isAction(item: MenuActionItem): boolean {
  return (
    item?.kind === "action" && typeof item.label === "string" && typeof item.onSelect === "function"
  );
}

function isMenuItem(item: MenuItem): boolean {
  if (item?.kind === "separator") return true;
  if (item?.kind !== "submenu") return isAction(item);
  return typeof item.label === "string" && Array.isArray(item.items) && item.items.every(isAction);
}

/** The app draws the items, so a menu it could not draw is refused here. */
export function checkedContextMenu(menu: ContextMenuContribution): ContextMenuContribution {
  const { x, y, items } = menu ?? {};
  if (!Number.isFinite(x) || !Number.isFinite(y))
    throw new Error("a menu needs a point to open at");
  if (!Array.isArray(items) || !items.every(isMenuItem)) {
    throw new Error("a menu needs a list of actions, separators, and submenus of actions");
  }
  return { x, y, items };
}

/** Show `menu` in place of any open one; the disposer removes it. */
export function showContextMenu(menu: OpenContextMenu): Disposer {
  for (const open of contextMenus.list()) open.close();
  return contextMenus.register(menu);
}
