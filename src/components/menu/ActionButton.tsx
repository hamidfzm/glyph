import { CheckIcon } from "@/components/icons/CheckIcon";
import type { ContextMenuActionItem } from "@/lib/contextMenuItems";
import { ignoreHeldEnter } from "@/lib/keyboard";
import { DANGER_CLASS, DISABLED_CLASS, ITEM_CLASS, ITEM_END_CLASS } from "./contextMenuStyles";

/** A menu row that runs something. */
export function ActionButton({
  index,
  item,
  onSelect,
}: {
  /** Where the row stands in its panel, which reads it back from the element. */
  index: number;
  item: ContextMenuActionItem;
  onSelect: () => void;
}) {
  const role =
    item.checked === undefined
      ? { role: "menuitem" }
      : { role: "menuitemcheckbox", "aria-checked": item.checked };
  const tone = item.disabled ? DISABLED_CLASS : item.danger ? DANGER_CLASS : "";
  return (
    <button
      type="button"
      data-index={index}
      {...role}
      // Not the `disabled` attribute, which would keep the arrow keys, and so a
      // screen reader, from reaching the item and learning that it exists.
      aria-disabled={item.disabled || undefined}
      aria-keyshortcuts={item.shortcut?.replace("Ctrl", "Control")}
      tabIndex={-1}
      className={`${ITEM_CLASS} ${tone}`}
      // An Enter still held is the one that opened this menu, or the one before.
      onKeyDown={ignoreHeldEnter}
      onClick={item.disabled ? undefined : onSelect}
    >
      {item.icon && <span className="opacity-80">{item.icon}</span>}
      <span className="truncate" dir={item.isName ? "auto" : undefined}>
        {item.label}
      </span>
      {item.detail && (
        <span className={`${ITEM_END_CLASS} max-w-[45%] truncate`}>
          <bdi>{item.detail}</bdi>
        </span>
      )}
      {item.checked && (
        <span className={ITEM_END_CLASS}>
          <CheckIcon />
        </span>
      )}
      {item.shortcut && (
        <span aria-hidden="true" className={ITEM_END_CLASS}>
          <kbd dir="ltr" className="font-[inherit]">
            {item.shortcut}
          </kbd>
        </span>
      )}
    </button>
  );
}
