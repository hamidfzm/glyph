import { type MouseEvent, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ContextMenuModel } from "@/components/menu/ContextMenu";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useTabsContext } from "@/contexts/TabsContext";
import { useOpenInNewWindow } from "@/hooks/useOpenInNewWindow";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { type ContextMenuPoint, contextMenuPoint } from "@/lib/contextMenuPoint";
import { isRtl } from "@/lib/locales";
import { buildTabMenuItems } from "@/lib/tabMenuItems";
import { tabLabel } from "@/lib/tabs";

interface TabMenuState extends ContextMenuPoint {
  tabId: string;
  trigger: HTMLElement;
}

/** The menu of a tab, raised from the strip or from the header's breadcrumb.
 *  `openAt` suppresses the native menu, which also stops the app-wide handler
 *  in `useContextMenu` from reacting; `openBelow` drops the menu from a button. */
export function useTabContextMenu() {
  const { t } = useTranslation("common");
  const { tabs, closeTabs } = useTabsContext();
  const tabViews = useRegistryEntries(usePluginsOptional()?.tabViews);
  const openInNewWindow = useOpenInNewWindow();
  const [state, setState] = useState<TabMenuState | null>(null);
  const close = useCallback(() => setState(null), []);

  const openAt = useCallback((e: MouseEvent<HTMLElement>, tabId: string) => {
    e.preventDefault();
    // The tab's wrapper takes the right-click; the button inside is its only focus stop.
    const trigger = e.currentTarget.querySelector("[data-tab-trigger]") as HTMLElement;
    setState({ ...contextMenuPoint(e), tabId, trigger });
  }, []);

  const openBelow = useCallback((trigger: HTMLElement, tabId: string) => {
    const rect = trigger.getBoundingClientRect();
    const alignRight = isRtl();
    setState({
      x: alignRight ? rect.right : rect.left,
      y: rect.bottom,
      alignRight,
      tabId,
      trigger,
    });
  }, []);

  const menu = useMemo<ContextMenuModel | null>(() => {
    if (!state) return null;
    const { tabId, ...placement } = state;
    // The tab can disappear under an open menu (an external delete closes it),
    // which would otherwise leave an empty popup behind.
    const tab = tabs.find((each) => each.id === tabId);
    if (!tab) return null;
    const items = buildTabMenuItems(tabs, tabId, closeTabs, openInNewWindow, t);
    return { ...placement, label: tabLabel(tab, tabViews, t), items };
  }, [state, tabs, closeTabs, openInNewWindow, tabViews, t]);

  return { menu, openAt, openBelow, close };
}
