import { useTranslation } from "react-i18next";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { FolderIcon } from "@/components/icons/FolderIcon";
import { OutlineIcon } from "@/components/icons/OutlineIcon";
import { PencilIcon } from "@/components/icons/PencilIcon";
import { SparkleIcon } from "@/components/icons/SparkleIcon";
import { SplitModeIcon } from "@/components/icons/SplitModeIcon";
import { ViewModeIcon } from "@/components/icons/ViewModeIcon";
import { ContextMenu } from "@/components/menu/ContextMenu";
import { PluginIcon } from "@/components/plugins/PluginIcon";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useTabsContext } from "@/contexts/TabsContext";
import { useCanSplit } from "@/hooks/useMediaQuery";
import { usePlatform } from "@/hooks/usePlatform";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { useTabContextMenu } from "@/hooks/useTabContextMenu";
import { useTabDragReorder } from "@/hooks/useTabDragReorder";
import { isCanvasFile } from "@/lib/canvasExtensions";
import { isImageFile } from "@/lib/imageExtensions";
import { isLooseFilePath } from "@/lib/looseFile";
import { isMobile } from "@/lib/platform";
import { findTabView } from "@/lib/plugins/tabViews";
import { EDITOR_MODE, effectiveEditorMode } from "@/lib/settings";
import { activeFileOf, tabLabel, tabPathOf } from "@/lib/tabs";
import { ActionBarButton } from "./ActionBarButton";
import { TabBarActions } from "./TabBarActions";
import { TabBreadcrumb } from "./TabBreadcrumb";

interface TabBarProps {
  // `null` when no AI provider is configured, hiding the chat toggle (same
  // convention as StatusBar's onOpenSync).
  onToggleAIChat?: (() => void) | null;
  aiChatOpen?: boolean;
  onOpenPalette: () => void;
}

export function TabBar({ onToggleAIChat, aiChatOpen, onOpenPalette }: TabBarProps) {
  const { t } = useTranslation("common");
  const {
    tabs,
    activeTabId,
    workspace,
    setActiveTab: onActivate,
    closeTab: onClose,
    setTabMode: onModeChange,
    moveTab: onMove,
    openFileDialog,
    tocEntries,
  } = useTabsContext();
  const { outlineVisible, toggleOutline } = useSidebarLayoutContext();
  const tabViews = useRegistryEntries(usePluginsOptional()?.tabViews);
  const { indicator, handlersFor } = useTabDragReorder(onMove);
  const { menu, openAt, close: closeMenu } = useTabContextMenu();
  const canSplit = useCanSplit();
  // Mobile has no native menu or keyboard shortcut, so the tab bar carries the
  // in-app controls: opening a file and toggling the outline drawer.
  const mobile = isMobile(usePlatform());
  // With nothing open the strip still carries the action buttons: on mobile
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
  // Images have a single read-only view, so the whole view/edit/split toggle is
  // hidden for them (as opposed to canvas, which keeps view + edit).
  const showModeToggle = activeTab !== null && activeFile !== null && !isImageFile(activeFile.path);
  // Split is offered only for markdown (canvas is its own editor) and only when
  // the viewport is wide enough for two panes; phones get view + edit only.
  const showSplit = activeFile !== null && !isCanvasFile(activeFile.path) && canSplit;
  // The rendered mode: a tab stored as split shows as view on a narrow screen,
  // so the view button, not the (hidden) split button, reads as active.
  const shownMode = activeFile ? effectiveEditorMode(activeFile.mode, canSplit) : undefined;
  // The strip only appears once there is a second tab to switch to. A phone
  // has no height to give it, so there it takes the breadcrumb's place.
  const strip = tabs.length > 1 && (
    <div className="tab-bar-scroll">
      {tabs.map((tab, index) => {
        const file = activeFileOf(tab);
        const dirty = file?.dirty ?? false;
        const view = tab.kind === "plugin" ? findTabView(tabViews, tab.view) : undefined;
        const label = tabLabel(tab, tabViews, t);
        // Mark file tabs opened from outside the workspace so they read as
        // independent documents, not part of the project tree.
        const loose = tab.kind === "file" && isLooseFilePath(tab.file.path, workspace?.root);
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
            data-loose={loose || undefined}
            data-drop={indicator?.index === index ? indicator.edge : undefined}
            data-tab-index={index}
            {...handlersFor(tab.id, index, label)}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                onClose(tab.id);
              }
            }}
            onContextMenu={(e) => openAt(e, tab.id)}
            title={tabPathOf(tab)}
          >
            <button
              type="button"
              className="tab-activate"
              onClick={() => onActivate(tab.id)}
              aria-label={label}
            >
              {dirty && <span className="tab-dirty-dot" />}
              {view?.icon && <PluginIcon svg={view.icon} className="opacity-70 -ms-0.5" />}
              <span className="tab-label">{label}</span>
            </button>
            <button
              type="button"
              className="tab-close"
              tabIndex={-1}
              aria-label={t("tabBar.closeTab", { label })}
              onClick={() => onClose(tab.id)}
            >
              <CloseIcon size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );

  return (
    <>
      {strip && !mobile && (
        <div className="tab-strip" data-print-hide="true">
          {strip}
        </div>
      )}
      <div className="tab-bar-container" data-print-hide="true">
        {strip && mobile ? (
          strip
        ) : activeTab ? (
          <TabBreadcrumb
            label={tabLabel(activeTab, tabViews, t)}
            path={tabPathOf(activeTab)}
            dirty={activeFile?.dirty ?? false}
            onContextMenu={(e) => openAt(e, activeTab.id)}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                onClose(activeTab.id);
              }
            }}
          />
        ) : (
          <div className="tab-bar-scroll" />
        )}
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
        {showModeToggle && (
          <div className="mode-switch">
            <ActionBarButton
              onClick={() => onModeChange(activeTab.id, EDITOR_MODE.view)}
              label={t("tabBar.viewMode")}
              title={t("tabBar.view")}
              active={shownMode === EDITOR_MODE.view}
            >
              <ViewModeIcon />
            </ActionBarButton>
            <ActionBarButton
              onClick={() => onModeChange(activeTab.id, EDITOR_MODE.edit)}
              label={t("tabBar.editMode")}
              title={t("tabBar.edit")}
              active={shownMode === EDITOR_MODE.edit}
            >
              <PencilIcon />
            </ActionBarButton>
            {showSplit && (
              <ActionBarButton
                onClick={() => onModeChange(activeTab.id, EDITOR_MODE.split)}
                label={t("tabBar.splitMode")}
                title={t("tabBar.split")}
                active={activeFile.mode === EDITOR_MODE.split}
              >
                <SplitModeIcon />
              </ActionBarButton>
            )}
          </div>
        )}
        <TabBarActions onOpenPalette={onOpenPalette} />
        {onToggleAIChat && (
          <div className="mode-toggle">
            <ActionBarButton
              onClick={onToggleAIChat}
              label={t("tabBar.aiChat")}
              active={aiChatOpen}
            >
              <SparkleIcon />
            </ActionBarButton>
          </div>
        )}
        <ContextMenu menu={menu} onClose={closeMenu} />
      </div>
    </>
  );
}
