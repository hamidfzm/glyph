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

/** What the API documents and no more: the app's own rows take fields it would not check here. */
function menuItem(item: MenuItem): MenuItem {
  if (item.kind === "separator") return { kind: "separator" };
  if (item.kind === "submenu") {
    return { kind: "submenu", label: item.label, items: item.items.map(actionItem) };
  }
  return actionItem(item);
}

function actionItem({ label, onSelect, danger }: MenuActionItem): MenuActionItem {
  return { kind: "action", label, onSelect, danger };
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
  return { x, y, items: items.map(menuItem) };
}

/** Show `menu` in place of any open one; the disposer removes it. */
export function showContextMenu(menu: OpenContextMenu): Disposer {
  for (const open of contextMenus.list()) open.close();
  return contextMenus.register(menu);
}
