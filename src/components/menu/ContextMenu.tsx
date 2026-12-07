import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { ContextMenuItem } from "@/lib/contextMenuItems";
import type { ContextMenuPoint } from "@/lib/contextMenuPoint";
import { ActionButton } from "./ActionButton";
import { SURFACE_CLASS } from "./contextMenuStyles";
import { SubmenuItem } from "./SubmenuItem";

export interface ContextMenuModel extends ContextMenuPoint {
  items: ContextMenuItem[];
  /** The element the menu was opened from. When set, the menu takes focus and
   *  hands it back there on closing. */
  trigger?: HTMLElement;
  /** What the menu acts on, announced when it takes focus. */
  label?: string;
}

interface ContextMenuProps {
  menu: ContextMenuModel | null;
  onClose: () => void;
}

const VIEWPORT_MARGIN = 4;

export function ContextMenu({ menu, onClose }: ContextMenuProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [openSubmenu, setOpenSubmenu] = useState<string | null>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  // Each right-click produces a fresh menu object. Reset transient state and
  // position it in one layout effect (before paint) so the clamp isn't undone
  // by a later passive effect. Clamps the menu back inside the viewport once
  // its real size is known.
  useLayoutEffect(() => {
    if (!menu) return;
    setOpenSubmenu(null);
    let x = menu.x;
    let y = menu.y;
    const rect = rootRef.current?.getBoundingClientRect();
    if (rect) {
      if (menu.alignRight) x = Math.max(VIEWPORT_MARGIN, x - rect.width);
      if (x + rect.width > window.innerWidth - VIEWPORT_MARGIN) {
        x = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
      }
      if (y + rect.height > window.innerHeight - VIEWPORT_MARGIN) {
        y = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);
      }
    }
    setPos({ x, y });
  }, [menu]);

  // Keyed on the trigger, not the model: callers rebuild an open menu when unrelated
  // state changes (a save replaces the tabs), which must not pull focus off an item.
  const trigger = menu?.trigger;
  useLayoutEffect(() => {
    if (!trigger) return;
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      // The body holds focus only when it went with the menu; elsewhere, the user moved it.
      if (document.activeElement === document.body) trigger.focus({ preventScroll: true });
    };
  }, [trigger]);

  // Dismiss on outside press, Escape, scroll, resize, or window blur.
  useEffect(() => {
    if (!menu) return;
    const handleOutsidePress = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) onClose();
    };
    // Captured and claimed, so the Escape that dismisses the menu does not
    // also close what it opened over (the lightbox).
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("mousedown", handleOutsidePress, true);
    // The Menu key raises another menu with no mousedown before it.
    window.addEventListener("contextmenu", handleOutsidePress, true);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    // Capture: scroll doesn't bubble, and the anchor often sits in an inner
    // scroller (the tab strip, the file tree) rather than the page itself.
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("mousedown", handleOutsidePress, true);
      window.removeEventListener("contextmenu", handleOutsidePress, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const run = (onSelect: () => void) => {
    onSelect();
    onClose();
  };

  const handleMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // Focus is back on the trigger before the browser moves it on from there.
    if (e.key === "Tab" && menu.trigger) onClose();
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = Array.from(e.currentTarget.querySelectorAll("button"));
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? current + 1 : current - 1;
    if (next < 0) items[items.length - 1].focus();
    else items[next % items.length].focus();
  };

  const rendered: ReactNode[] = [];
  let separatorCount = 0;
  for (const item of menu.items) {
    if (item.kind === "separator") {
      separatorCount += 1;
      rendered.push(
        <hr
          key={`separator-${separatorCount}`}
          className="-mx-1 my-1 border-0 border-t border-[var(--color-border)]"
        />,
      );
      continue;
    }
    if (item.kind === "submenu") {
      const open = openSubmenu === item.label;
      rendered.push(
        <SubmenuItem
          key={item.label}
          item={item}
          open={open}
          onToggle={() => setOpenSubmenu(open ? null : item.label)}
          onRun={run}
        />,
      );
      continue;
    }
    rendered.push(
      <ActionButton key={item.label} item={item} onSelect={() => run(item.onSelect)} />,
    );
  }

  // In the body, since a filter or transform on an ancestor (the sidebar's blur on
  // macOS, the compact drawer) would make it the containing block of a fixed menu.
  return createPortal(
    <div
      ref={rootRef}
      role="menu"
      aria-orientation="vertical"
      aria-label={menu.label}
      tabIndex={-1}
      data-print-hide="true"
      className={`fixed outline-hidden ${SURFACE_CLASS}`}
      style={{ top: pos.y, left: pos.x }}
      // React bubbles a portal's events up the tree that rendered it; a press
      // here must not drag the sidebar drawer.
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={handleMenuKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {rendered}
    </div>,
    document.body,
  );
}
