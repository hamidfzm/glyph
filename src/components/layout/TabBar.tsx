import { useTranslation } from "react-i18next";
import { FolderIcon } from "@/components/icons/FolderIcon";
import { OutlineIcon } from "@/components/icons/OutlineIcon";
import { SparkleIcon } from "@/components/icons/SparkleIcon";
import { ContextMenu } from "@/components/menu/ContextMenu";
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

/** The header of the document column. The tabs are in the title bar, or here on
 *  a phone, which has none. */
export function TabBar({ onToggleAIChat, aiChatOpen, onOpenPalette }: TabBarProps) {
  const { t } = useTranslation("common");
  const { tabs, activeTabId, closeTab, openFileDialog, tocEntries } = useTabsContext();
  const { outlineVisible, toggleOutline } = useSidebarLayoutContext();
  const tabViews = useRegistryEntries(usePluginsOptional()?.tabViews);
  const { menu, openAt, openBelow, close: closeMenu } = useTabContextMenu();
  // Mobile has no native menu or keyboard shortcut, so the header carries the
  // in-app controls: opening a file and toggling the outline drawer.
  const mobile = isMobile(usePlatform());
  // With nothing open the header still carries the action buttons: on mobile
  // they are the only route to the palette and to plugin commands like the
  // graph, and "workspace open, no document open" is when that one is most
  // useful.
  if (tabs.length === 0) {
    return (
      <div className="tab-bar-container" data-print-hide="true">
        <div className="tab-bar-scroll" />
        <TabBarActions onOpenPalette={onOpenPalette} />
      </div>
    );
  }

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const activeFile = activeFileOf(activeTab);
  // On a phone the tabs take the breadcrumb's place once there is a second one.
  const hasStrip = mobile && tabs.length > 1;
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
    <div className="tab-bar-container" data-print-hide="true">
      {hasStrip ? <TabStrip onContextMenu={openAt} /> : breadcrumb}
      {mobile && (
        <div className="mode-toggle">
          {activeFile !== null && tocEntries.length > 0 && (
            <ActionBarButton
              onClick={toggleOutline}
              label={outlineVisible ? t("sidebar.hideOutline") : t("sidebar.showOutline")}
              command="toggle-outline-sidebar"
              active={outlineVisible}
            >
              <OutlineIcon active={outlineVisible} />
            </ActionBarButton>
          )}
          <ActionBarButton onClick={openFileDialog} label={t("emptyState.openFile")} command="open">
            <FolderIcon />
          </ActionBarButton>
        </div>
      )}
      {/* Images have a single read-only view, so they get no mode switch
            (as opposed to an editable plugin view, which keeps view + edit). */}
      {activeTab && activeFile && !isImageFile(activeFile.path) && (
        <ModeSwitch tabId={activeTab.id} file={activeFile} />
      )}
      <TabBarActions onOpenPalette={onOpenPalette} />
      {onToggleAIChat && (
        <div className="mode-toggle">
          <ActionBarButton
            onClick={onToggleAIChat}
            label={t("tabBar.aiChat")}
            command="ai-chat"
            active={aiChatOpen ?? false}
          >
            <SparkleIcon />
          </ActionBarButton>
        </div>
      )}
      <ContextMenu menu={menu} onClose={closeMenu} />
    </div>
  );
}
