import { ChevronRightIcon } from "@/components/icons/ChevronRightIcon";
import type { ContextMenuSubmenuItem } from "@/lib/contextMenuItems";
import { ITEM_CLASS, ITEM_END_CLASS } from "./contextMenuStyles";

/** A menu row that opens a nested menu beside it. The panel it sits in owns
 *  which submenu is open, so only one is at a time. */
export function SubmenuItem({
  index,
  item,
  open,
  onOpen,
}: {
  /** Where the row stands in its panel, which reads it back from the element. */
  index: number;
  item: ContextMenuSubmenuItem;
  open: boolean;
  /** `byKeyboard`: the key that opened it also moves focus into it. */
  onOpen: (row: HTMLElement, byKeyboard: boolean) => void;
}) {
  return (
    <button
      type="button"
      data-index={index}
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={open}
      tabIndex={-1}
      className={ITEM_CLASS}
      // Enter and Space click with no pointer position.
      onClick={(e) => onOpen(e.currentTarget, e.detail === 0)}
    >
      <span className="truncate">{item.label}</span>
      <span aria-hidden="true" className={ITEM_END_CLASS}>
        <ChevronRightIcon />
      </span>
    </button>
  );
}
