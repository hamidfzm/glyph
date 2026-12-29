import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { PluginIcon } from "@/components/plugins/PluginIcon";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useTabsContext } from "@/contexts/TabsContext";
import { useActiveTabInView } from "@/hooks/useActiveTabInView";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { useTabDragReorder } from "@/hooks/useTabDragReorder";
import { isRtl } from "@/lib/locales";
import { blurEditableView } from "@/lib/plugins/documentViews";
import { findTabView } from "@/lib/plugins/tabViews";
import { activeFileOf, tabLabel, tabPathOf } from "@/lib/tabs";
import { FileIcon } from "./FileIcon";

interface TabStripProps {
  onContextMenu: (e: MouseEvent<HTMLElement>, tabId: string) => void;
}

/** The open tabs: click to switch, drag to reorder, middle-click or the close
 *  button to close, right-click for the tab's menu. */
export function TabStrip({ onContextMenu }: TabStripProps) {
  const { t } = useTranslation("common");
  const { tabs, activeTabId, setActiveTab, closeTab, moveTab } = useTabsContext();
  const tabViews = useRegistryEntries(usePluginsOptional()?.tabViews);
  const { indicator, handlersFor } = useTabDragReorder(moveTab);
  useActiveTabInView(activeTabId);

  return (
    <div
      className="tab-bar-scroll"
      // A mouse wheel only turns one way, and the strip only scrolls the other.
      onWheel={(e) => {
        if (e.deltaX === 0) e.currentTarget.scrollLeft += isRtl() ? -e.deltaY : e.deltaY;
      }}
    >
      {tabs.map((tab, index) => {
        const dirty = activeFileOf(tab)?.dirty ?? false;
        const view = tab.kind === "plugin" ? findTabView(tabViews, tab.view) : undefined;
        const label = tabLabel(tab, tabViews, t);
        return (
          // Wrapper is a div, not a button, so the close <button> below it
          // is a valid sibling instead of an HTML-invalid nested button.
          // Click-to-activate lives on the inner `tab-activate` button.
          // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only carries pointer affordances (drag, middle-click, right-click); the Menu key fires contextmenu on the focused inner button and bubbles here
          <div
            key={tab.id}
            className="tab-item"
            data-active={tab.id === activeTabId || undefined}
            data-tab-kind={tab.kind}
            data-drop={indicator?.index === index ? indicator.edge : undefined}
            data-tab-index={index}
            // Dragging a tab reorders it; the title bar around it moves the window.
            data-tauri-drag-region="false"
            {...handlersFor(tab.id, index, label)}
            // Chromium scrolls by the pointer after a middle press, with no click.
            // Prevented, the press leaves the focus alone, and WebKitGTK pastes
            // the selection into a focused field on release.
            onMouseDown={(e) => {
              if (e.button !== 1) return;
              e.preventDefault();
              blurEditableView();
            }}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                closeTab(tab.id);
              }
            }}
            onContextMenu={(e) => onContextMenu(e, tab.id)}
            title={tabPathOf(tab)}
          >
            <button
              type="button"
              className="tab-activate"
              data-tab-trigger=""
              onClick={() => setActiveTab(tab.id)}
              aria-label={label}
            >
              {tab.kind === "file" && <FileIcon path={tab.file.path} className="opacity-70" />}
              {view?.icon && <PluginIcon svg={view.icon} className="opacity-70" />}
              <span className="tab-label" dir="auto">
                {label}
              </span>
            </button>
            <button
              type="button"
              className="tab-close"
              tabIndex={-1}
              aria-label={t("tabBar.closeTab", { label })}
              // Empty, so the tab's own native tooltip does not show over this one.
              title=""
              data-tip={t("tabBar.closeTab", { label })}
              data-tip-command={tab.id === activeTabId ? "close-tab" : undefined}
              onClick={() => closeTab(tab.id)}
            >
              {dirty && <span className="tab-dirty-dot" />}
              <CloseIcon size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
