import {
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ContextMenuItem } from "@/lib/contextMenuItems";
import type { ContextMenuPoint } from "@/lib/contextMenuPoint";
import { isRtl } from "@/lib/locales";
import { menuKeyTarget } from "@/lib/menuKeys";
import { menuPosition, submenuPosition } from "@/lib/menuPosition";
import { ActionButton } from "./ActionButton";
import { SURFACE_CLASS } from "./contextMenuStyles";
import { SubmenuItem } from "./SubmenuItem";

interface MenuPanelProps {
  ref?: Ref<HTMLDivElement>;
  items: ContextMenuItem[];
  label?: string;
  /** Where the panel opens: at a point, or beside the row of its parent. */
  anchor: ContextMenuPoint | HTMLElement;
  /** Move focus to the first row on opening. */
  focusFirst?: boolean;
  onRun: (onSelect: () => void) => void;
  /** Close the panel and return to its parent. Absent on the root. */
  onBack?: () => void;
  onTab?: () => void;
  onPointerEnter?: () => void;
}

// Long enough to cross the rows between a submenu's row and the submenu.
const HOVER_DELAY = 180;

const ROWS = "button";
const rowsOf = (panel: HTMLElement) => Array.from(panel.querySelectorAll<HTMLElement>(ROWS));

/** One panel of a menu, and the submenu open beside it. The submenu is a
 *  sibling, not a child, so that a panel that scrolls does not clip it. */
export function MenuPanel({
  ref,
  items,
  label,
  anchor,
  focusFirst = false,
  onRun,
  onBack,
  onTab,
  onPointerEnter,
}: MenuPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => panelRef.current as HTMLDivElement);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [submenu, setSubmenu] = useState<{
    index: number;
    row: HTMLElement;
    byKeyboard: boolean;
  } | null>(null);
  const hoverTimer = useRef(0);
  const cancelHover = () => window.clearTimeout(hoverTimer.current);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  // Placed before paint, once its real size is known. By its coordinates and
  // not by the anchor itself: callers rebuild the model of an open menu, which
  // must not close the submenu the user is in.
  const row = anchor instanceof HTMLElement ? anchor : null;
  const { x, y, alignRight } =
    anchor instanceof HTMLElement ? ({ x: 0, y: 0 } as ContextMenuPoint) : anchor;
  const { length } = items;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `length` stands for the menu's height
  useLayoutEffect(() => {
    const size = panelRef.current?.getBoundingClientRect();
    if (!size) return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    setPosition(
      row
        ? submenuPosition(row.getBoundingClientRect(), size, viewport, isRtl())
        : menuPosition({ x, y, alignRight }, size, viewport),
    );
  }, [row, x, y, alignRight, length]);

  useLayoutEffect(() => {
    if (focusFirst && panelRef.current) rowsOf(panelRef.current)[0]?.focus({ preventScroll: true });
  }, [focusFirst]);

  const open = (index: number, row: HTMLElement, byKeyboard: boolean) => {
    cancelHover();
    setSubmenu({ index, row, byKeyboard });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    delete e.currentTarget.dataset.pointer;
    // Focus is back on the trigger before the browser moves it on from there.
    if (e.key === "Tab") onTab?.();
    const rows = rowsOf(e.currentTarget);
    const current = rows.indexOf(document.activeElement as HTMLElement);
    const [inward, outward] = isRtl() ? ["ArrowLeft", "ArrowRight"] : ["ArrowRight", "ArrowLeft"];
    if (e.key === inward && rows[current]?.getAttribute("aria-haspopup")) {
      e.preventDefault();
      rows[current].click();
      return;
    }
    if ((e.key === outward || e.key === "Escape") && onBack) {
      e.preventDefault();
      e.stopPropagation();
      onBack();
      return;
    }
    // Shortcuts wait until the menu is closed. Alt itself closes the app menu.
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if (e.key === "Alt" || e.key === "Control" || e.key === "Meta") return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const next = menuKeyTarget(
      e.key,
      rows.map((row) => row.textContent ?? ""),
      current,
    );
    if (next === null) return;
    e.preventDefault();
    setSubmenu(null);
    rows[next].focus();
  };

  // The pointer opens and closes submenus after a pause, and carries focus
  // along when the menu has it, so that one row is lit and not two.
  const handlePointerOver = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const row = (e.target as HTMLElement).closest<HTMLElement>(ROWS);
    if (!row) return;
    // The ring marks a row for the keyboard; under the pointer its ground does.
    e.currentTarget.dataset.pointer = "";
    const isInside = e.currentTarget.parentElement?.contains(document.activeElement);
    if (isInside && document.activeElement !== row) row.focus({ preventScroll: true });
    cancelHover();
    hoverTimer.current = window.setTimeout(() => {
      const index = Number(row.dataset.index);
      if (items[index]?.kind !== "submenu") setSubmenu(null);
      else if (submenu?.index !== index) setSubmenu({ index, row, byKeyboard: false });
    }, HOVER_DELAY);
  };

  const openItem = submenu && items[submenu.index];

  return (
    <>
      <div
        ref={panelRef}
        role="menu"
        aria-orientation="vertical"
        aria-label={label}
        tabIndex={-1}
        className={SURFACE_CLASS}
        style={{ top: position.y, left: position.x }}
        onKeyDown={handleKeyDown}
        // React bubbles a portal's events up the tree that rendered it; a press
        // here must not drag the sidebar drawer.
        onPointerDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
        onPointerEnter={onPointerEnter}
        onPointerOver={handlePointerOver}
      >
        {items.map((item, index) => {
          // The position is the only name every item has: two plugins may
          // offer the same words, and a separator has none.
          const key = `${index}`;
          if (item.kind === "separator") {
            return (
              <hr key={key} className="shrink-0 h-px mx-2 my-1 border-0 bg-[var(--color-border)]" />
            );
          }
          if (item.kind === "submenu") {
            return (
              <SubmenuItem
                key={key}
                index={index}
                item={item}
                open={submenu?.index === index}
                onOpen={(row, byKeyboard) => open(index, row, byKeyboard)}
              />
            );
          }
          return (
            <ActionButton
              key={key}
              index={index}
              item={item}
              onSelect={() => onRun(item.onSelect)}
            />
          );
        })}
      </div>
      {submenu && openItem?.kind === "submenu" && (
        <MenuPanel
          key={submenu.index}
          items={openItem.items}
          label={openItem.label}
          anchor={submenu.row}
          focusFirst={submenu.byKeyboard}
          onRun={onRun}
          onTab={onTab}
          onBack={() => {
            submenu.row.focus();
            setSubmenu(null);
          }}
          onPointerEnter={cancelHover}
        />
      )}
    </>
  );
}
