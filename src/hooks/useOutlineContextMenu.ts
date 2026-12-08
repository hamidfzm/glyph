import { type MouseEvent, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ContextMenuModel } from "@/components/menu/ContextMenu";
import type { TocEntry } from "@/hooks/useTableOfContents";
import { type ContextMenuPoint, contextMenuPoint } from "@/lib/contextMenuPoint";
import { buildOutlineMenuItems } from "@/lib/outlineMenuItems";

interface OutlineMenuState extends ContextMenuPoint {
  entry: TocEntry;
  trigger: HTMLElement;
}

/** Right-click menu for the Outline's heading rows. `openAt` suppresses the native
 *  menu, which also stops the app-wide handler in `useContextMenu` from reacting. */
export function useOutlineContextMenu(entries: TocEntry[]) {
  const { t } = useTranslation("common");
  const [state, setState] = useState<OutlineMenuState | null>(null);
  const close = useCallback(() => setState(null), []);

  const openAt = useCallback((e: MouseEvent<HTMLElement>, entry: TocEntry) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    setState({ ...contextMenuPoint(e), entry, trigger: e.currentTarget });
  }, []);

  const menu = useMemo<ContextMenuModel | null>(() => {
    // The heading can go under an open menu: an edit, a reload, a tab switch.
    if (!state || !entries.includes(state.entry)) return null;
    const { entry, ...placement } = state;
    return { ...placement, label: entry.text, items: buildOutlineMenuItems(entry, t) };
  }, [state, entries, t]);

  return { menu, openAt, close };
}
