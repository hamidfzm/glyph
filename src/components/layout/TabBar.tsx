import { useTranslation } from "react-i18next";
import { FolderIcon } from "@/components/icons/FolderIcon";
import { OutlineIcon } from "@/components/icons/OutlineIcon";
import { SparkleIcon } from "@/components/icons/SparkleIcon";
import { ContextMenu } from "@/components/menu/ContextMenu";
import { useAppMenu, useTitleBarDrag } from "@/contexts/AppMenuContext";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useTabsContext } from "@/contexts/TabsContext";
import { usePlatform } from "@/hooks/usePlatform";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { useTabContextMenu } from "@/hooks/useTabContextMenu";
import { isImageFile } from "@/lib/imageExtensions";
import { isMobile } from "@/lib/platform";
import { activeFileOf, tabLabel, tabPathOf } from "@/lib/tabs";
import { ActionBarButton } from "./ActionBarButton";
import { AppMenuButton } from "./AppMenuButton";
import { ModeSwitch } from "./ModeSwitch";
import { TabBarActions } from "./TabBarActions";
import { TabBreadcrumb } from "./TabBreadcrumb";
import { TabStrip } from "./TabStrip";

interface TabBarProps {
  // `null` when no AI provider is configured, hiding the chat toggle (same
  // convention as StatusBar's onOpenSync).
  onToggleAIChat?: (() => void) | null;
  aiChatOpen?: boolean;
  onOpenPalette: () => void;
}

/** The header of the document column, and the row of tabs under it. */
export function TabBar({ onToggleAIChat, aiChatOpen, onOpenPalette }: TabBarProps) {
  const { t } = useTranslation("common");
  const { tabs, activeTabId, closeTab, openFileDialog, tocEntries, workspace } = useTabsContext();
  const { filesVisible, outlineVisible, toggleOutline } = useSidebarLayoutContext();
  const tabViews = useRegistryEntries(usePluginsOptional()?.tabViews);
  const { menu, openAt, openBelow, close: closeMenu } = useTabContextMenu();
  // Mobile has no native menu or keyboard shortcut, so the header carries the
  // in-app controls: opening a file and toggling the outline drawer.
  const mobile = isMobile(usePlatform());
  // The files sidebar carries the mark, and with it the app menu, while it shows.
  const hasBrandRow = workspace !== null && filesVisible;
  const mark = useAppMenu() && !hasBrandRow && <AppMenuButton />;
  const titleBarDrag = useTitleBarDrag();
  // With nothing open the header still carries the action buttons: on mobile
  // they are the only route to the palette and to plugin commands like the
  // graph, and "workspace open, no document open" is when that one is most
  // useful.
  if (tabs.length === 0) {
    return (
      <div className="tab-bar">
        <div
          className="tab-bar-container"
          data-print-hide="true"
          data-tauri-drag-region={titleBarDrag}
        >
          {mark}
          <div className="tab-bar-scroll" />
          <TabBarActions onOpenPalette={onOpenPalette} />
        </div>
      </div>
    );
  }

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const activeFile = activeFileOf(activeTab);
  // The strip only appears once there is a second tab to switch to. A phone
  // has no height to give it a row, so there it takes the breadcrumb's place.
  const hasStrip = tabs.length > 1;
  const strip = <TabStrip onContextMenu={openAt} />;
  const breadcrumb = activeTab ? (
    <TabBreadcrumb
      label={tabLabel(activeTab, tabViews, t)}
      path={tabPathOf(activeTab)}
      dirty={activeFile?.dirty ?? false}
      onContextMenu={(e) => openAt(e, activeTab.id)}
      onOpenMenu={(button) => openBelow(button, activeTab.id)}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          closeTab(activeTab.id);
        }
      }}
    />
  ) : (
    <div className="tab-bar-scroll" />
  );

  return (
    <div className="tab-bar">
      <div
        className="tab-bar-container"
        data-print-hide="true"
        data-tauri-drag-region={titleBarDrag}
      >
        {mark}
        {hasStrip && mobile ? strip : breadcrumb}
        {mobile && (
          <div className="mode-toggle">
            {activeFile !== null && tocEntries.length > 0 && (
              <ActionBarButton
                onClick={toggleOutline}
                label={outlineVisible ? t("sidebar.hideOutline") : t("sidebar.showOutline")}
                active={outlineVisible}
              >
                <OutlineIcon active={outlineVisible} />
              </ActionBarButton>
            )}
            <ActionBarButton onClick={openFileDialog} label={t("emptyState.openFile")}>
              <FolderIcon />
            </ActionBarButton>
          </div>
        )}
        {/* Images have a single read-only view, so they get no mode switch
            (as opposed to canvas, which keeps view + edit). */}
        {activeTab && activeFile && !isImageFile(activeFile.path) && (
          <ModeSwitch tabId={activeTab.id} file={activeFile} />
        )}
        <TabBarActions onOpenPalette={onOpenPalette} />
        {onToggleAIChat && (
          <div className="mode-toggle">
            <ActionBarButton
              onClick={onToggleAIChat}
              label={t("tabBar.aiChat")}
              active={aiChatOpen ?? false}
            >
              <SparkleIcon />
            </ActionBarButton>
          </div>
        )}
        <ContextMenu menu={menu} onClose={closeMenu} />
      </div>
      {hasStrip && !mobile && (
        <div className="tab-strip" data-print-hide="true">
          {strip}
        </div>
      )}
    </div>
  );
}
