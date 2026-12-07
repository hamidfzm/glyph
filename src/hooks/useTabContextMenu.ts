import { type MouseEvent, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ContextMenuModel } from "@/components/menu/ContextMenu";
import { useTabsContext } from "@/contexts/TabsContext";
import { useOpenInNewWindow } from "@/hooks/useOpenInNewWindow";
import { type ContextMenuPoint, contextMenuPoint } from "@/lib/contextMenuPoint";
import { buildTabMenuItems } from "@/lib/tabMenuItems";

interface TabMenuState extends ContextMenuPoint {
  tabId: string;
}

/** Right-click menu for the tab strip. `openAt` suppresses the native menu,
 *  which also stops the app-wide handler in `useContextMenu` from reacting. */
export function useTabContextMenu() {
  const { t } = useTranslation("common");
  const { tabs, closeTabs } = useTabsContext();
  const openInNewWindow = useOpenInNewWindow();
  const [state, setState] = useState<TabMenuState | null>(null);
  const close = useCallback(() => setState(null), []);

  const openAt = useCallback((e: MouseEvent, tabId: string) => {
    e.preventDefault();
    setState({ ...contextMenuPoint(e), tabId });
  }, []);

  const menu = useMemo<ContextMenuModel | null>(() => {
    if (!state) return null;
    const { tabId, ...point } = state;
    const items = buildTabMenuItems(tabs, tabId, closeTabs, openInNewWindow, t);
    // The tab can disappear under an open menu (an external delete closes it),
    // which would otherwise leave an empty popup behind.
    if (items.length === 0) return null;
    return { ...point, items };
  }, [state, tabs, closeTabs, openInNewWindow, t]);

  return { menu, openAt, close };
}
