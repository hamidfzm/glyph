import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { ContextMenuItem } from "@/lib/contextMenuItems";
import type { ContextMenuPoint } from "@/lib/contextMenuPoint";
import { isSystemKey } from "@/lib/keyboard";
import { MenuPanel } from "./MenuPanel";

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

/** A themed menu, opened at a point. Right-click menus and the app menu are
 *  both this one. */
export function ContextMenu({ menu, onClose }: ContextMenuProps) {
  // Both the panel and the submenus beside it are in here.
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Keyed on the trigger, not the model: callers rebuild an open menu when unrelated
  // state changes (a save replaces the tabs), which must not pull focus off an item.
  const trigger = menu?.trigger;
  useLayoutEffect(() => {
    if (!trigger) return;
    const root = rootRef.current;
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      // Still in the menu, or on the body when it went with the menu; elsewhere,
      // the user moved it.
      const active = document.activeElement;
      if (active === document.body || root?.contains(active))
        trigger.focus({ preventScroll: true });
    };
  }, [trigger]);

  // Dismiss on outside press, Escape, scroll, resize, or window blur.
  useEffect(() => {
    if (!menu) return;
    const isInside = (e: Event) => !!rootRef.current?.contains(e.target as Node);
    const handleOutsidePress = (e: MouseEvent) => {
      if (!isInside(e)) onClose();
    };
    // A menu taller than the window scrolls itself.
    const handleScroll = (e: Event) => {
      if (!isInside(e)) onClose();
    };
    // Captured and claimed, so the Escape that dismisses the menu does not
    // also close what it opened over (the lightbox).
    const handleKeyDown = (e: KeyboardEvent) => {
      // Alt+F4 can raise a prompt over the menu, and its keys are its own.
      if ((e.target as Element).closest?.(".prompt-overlay")) return;
      // Shortcuts wait until the menu is closed, wherever focus is: a
      // right-click menu over the document does not take it.
      if ((e.ctrlKey || e.metaKey || e.altKey) && !isSystemKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      // WebKit types a key nobody claims at the document's caret, even with the
      // focus in the menu. A row still needs Enter and Space, and Tab moves on.
      const pressesRow =
        (e.key === "Enter" || e.key === " ") &&
        isInside(e) &&
        (e.target as Element).closest("button");
      if (!pressesRow && e.key !== "Tab" && !isSystemKey(e)) e.preventDefault();
      if (e.key !== "Escape") return;
      // From a submenu it goes back one level, which the submenu's panel does.
      const panel = isInside(e) && (e.target as Element).closest("[role=menu]");
      if (panel && panel !== panelRef.current) return;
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
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("mousedown", handleOutsidePress, true);
      window.removeEventListener("contextmenu", handleOutsidePress, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const run = (onSelect: () => void) => {
    onSelect();
    onClose();
  };

  // In the body, since a filter or transform on an ancestor (the sidebar's blur on
  // macOS, the compact drawer) would make it the containing block of a fixed menu.
  return createPortal(
    <div ref={rootRef} data-print-hide="true">
      <MenuPanel
        ref={panelRef}
        items={menu.items}
        label={menu.label}
        anchor={menu}
        onRun={run}
        onTab={menu.trigger ? onClose : undefined}
      />
    </div>,
    document.body,
  );
}
