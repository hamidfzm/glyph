import { useCallback, useMemo, useState } from "react";
import { AppMenuProvider } from "@/contexts/AppMenuProvider";
import { useTabsContext } from "@/contexts/TabsContext";
import { useAppModals } from "@/hooks/useAppModals";
import { useAutoSave } from "@/hooks/useAutoSave";
import { useCliExport } from "@/hooks/useCliExport";
import { useCliServe } from "@/hooks/useCliServe";
import { useCloseFlush } from "@/hooks/useCloseFlush";
import { useCommandPaletteController } from "@/hooks/useCommandPaletteController";
import { useContextMenu } from "@/hooks/useContextMenu";
import { useDocumentUndoRedo } from "@/hooks/useDocumentUndoRedo";
import { useErrorReporting } from "@/hooks/useErrorReporting";
import { useMenuEvents } from "@/hooks/useMenuEvents";
import { useMenuHandlers } from "@/hooks/useMenuHandlers";
import { useMenuShortcuts } from "@/hooks/useMenuShortcuts";
import { useNativeKeybindings } from "@/hooks/useNativeKeybindings";
import { useNativeMenuLabels } from "@/hooks/useNativeMenuLabels";
import { useNativeMenuState } from "@/hooks/useNativeMenuState";
import { useNavigationShortcuts } from "@/hooks/useNavigationShortcuts";
import { usePlatform } from "@/hooks/usePlatform";
import { usePluginAppBridge } from "@/hooks/usePluginAppBridge";
import { usePluginCommandShortcuts } from "@/hooks/usePluginCommandShortcuts";
import { usePluginMenuItems } from "@/hooks/usePluginMenuItems";
import { usePluginThemeBridge } from "@/hooks/usePluginThemeBridge";
import { useSettings } from "@/hooks/useSettings";
import { useShellControllers } from "@/hooks/useShellControllers";
import { useTabReorderShortcuts } from "@/hooks/useTabReorderShortcuts";
import { useWindowClose } from "@/hooks/useWindowClose";
import { useWindowReveal } from "@/hooks/useWindowReveal";
import { useWorkspaceSearch } from "@/hooks/useWorkspaceSearch";
import type { MenuFlags } from "@/lib/appMenu";
import { autoSaveDocuments } from "@/lib/autoSaveDocuments";
import { canShareLink } from "@/lib/canShareLink";
import { isImageFile } from "@/lib/imageExtensions";
import { isMobile } from "@/lib/platform";
import { AIChatPanel } from "./ai/lazyAIChatPanel";
import { DocumentPane } from "./DocumentPane";
import { AppBanners } from "./layout/AppBanners";
import { AppModals } from "./layout/AppModals";
import { EmptyState } from "./layout/EmptyState";
import { ExportToasts } from "./layout/lazyExportToasts";
import { TooltipLayer } from "./layout/lazyTooltipLayer";
import { Sidebar } from "./layout/Sidebar";
import { SidebarDrawerBackdrop } from "./layout/SidebarDrawerBackdrop";
import { StatusBar } from "./layout/StatusBar";
import { TabBar } from "./layout/TabBar";
import { TitleBar } from "./layout/TitleBar";
import { ContextMenu } from "./menu/ContextMenu";
import { CommandPalette } from "./modals/CommandPalette";
import { SearchPanel } from "./modals/lazySearchPanel";
import { MarkdownMounts } from "./plugins/MarkdownMounts";
import { PluginContextMenu } from "./plugins/PluginContextMenu";

// All the wiring that used to live inside App: menu events, AI/TTS/Print
// controllers, native-menu enable state, zoom, context menu, autosave. The
// component is "the shell"; the only reason it's not called App is that the
// real <App> is a tiny provider stack and we want both files to stay focused.
export function AppShell() {
  const platform = usePlatform();
  const { settings, loaded } = useSettings();
  const tabs = useTabsContext();

  // Opt-in crash/error reporting; inert in dev and until the user enables it.
  useErrorReporting(settings.privacy.errorReporting, loaded);

  // Reveal the window (created hidden in tauri.conf.json) once settings/theme
  // are loaded, avoiding the white flash + geometry jump on launch.
  useWindowReveal();

  // Keep what plugins may read of the app in sync, and let them open files.
  usePluginAppBridge();
  usePluginThemeBridge();

  const {
    tabs: openTabs,
    activeTab,
    activeFile,
    activeTabId,
    initializing,
    displayContent,
    workspace,
    openFolder,
    createWorkspace,
    openFile,
    openFileDialog,
    newDocument,
    createNoteInWorkspace,
    createDocumentInWorkspace,
    saveDocument,
    flushForClose,
    flushSessionForClose,
    undoEdit,
    redoEdit,
    moveActiveTab,
    navigateBack,
    navigateForward,
    workspaceFiles,
    tocEntries,
  } = tabs;

  // Headless CLI export: runs and exits when the process was launched with
  // `glyph export`, a no-op otherwise.
  useCliExport({ entries: tocEntries, content: displayContent });
  // The other headless launch: renders repeatedly and never exits.
  useCliServe();

  useDocumentUndoRedo({ activeTabId, platform, onUndo: undoEdit, onRedo: redoEdit });
  useTabReorderShortcuts({ platform, onMove: moveActiveTab });
  useNavigationShortcuts({ platform });

  const [searchOpen, setSearchOpen] = useState(false);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const workspaceSearch = useWorkspaceSearch();
  const modals = useAppModals();

  // With autosave off the list is empty, so nothing is scheduled (Save and
  // close-flush still work).
  const autoSave = settings.behavior.autoSave;
  const dirtyDocuments = useMemo(
    () => (autoSave ? autoSaveDocuments(openTabs) : []),
    [openTabs, autoSave],
  );
  useAutoSave({ documents: dirtyDocuments, save: saveDocument });

  // Intercept native window close / app exit: flush pending settings, the
  // workspace session snapshot, and every dirty tab (confirming on failure)
  // before the window is allowed to close.
  useWindowClose(useCloseFlush(flushForClose, flushSessionForClose));

  const controllers = useShellControllers();
  const { aiController, tts, exporters, siteExporter, exportNotice, runPluginExporter } =
    controllers;

  const shareable = canShareLink(activeFile);
  const menuFlags: MenuFlags = {
    hasTab: openTabs.length > 0,
    hasFile: activeFile?.content != null,
    hasContent: (displayContent ?? "").length > 0,
    hasWorkspace: workspace !== null,
    aiConfigured: aiController.configured,
    ttsAvailable: tts.available,
    hasDirty: activeFile?.dirty ?? false,
    autoSave,
    canShareLink: shareable,
  };
  useNativeMenuState(menuFlags);
  useNativeMenuLabels();
  usePluginMenuItems(runPluginExporter);

  const menuHandlers = useMenuHandlers({
    modals,
    controllers,
    onFind: openSearch,
    onSearchWorkspace: workspaceSearch.openPanel,
  });
  useMenuEvents(menuHandlers);
  useMenuShortcuts({ platform, handlers: menuHandlers, flags: menuFlags });
  usePluginCommandShortcuts(platform);
  useNativeKeybindings();

  const palette = useCommandPaletteController({
    platform,
    workspaceOpen: workspace !== null,
    canShareLink: shareable,
    workspaceFiles,
    tocEntries,
    actions: useMemo(
      () => ({
        ...menuHandlers,
        openSyncSettings: modals.openSyncSettings,
        openWorkspaceFile: openFile,
        runPluginExporter,
        navigateBack,
        navigateForward,
      }),
      [
        menuHandlers,
        modals.openSyncSettings,
        openFile,
        runPluginExporter,
        navigateBack,
        navigateForward,
      ],
    ),
  });

  // Themed right-click menu for the markdown viewer: text-content actions only.
  // Other surfaces own their menus; menu/zoom commands have shortcuts/buttons.
  const contextMenuActions = useMemo(
    () => ({
      ttsSpeak: tts.speak,
      ttsStop: tts.stop,
      ttsSpeaking: tts.speaking,
      ttsAvailable: tts.available,
      aiAction: aiController.runAction,
      aiConfigured: aiController.configured,
      content: displayContent,
    }),
    [tts, aiController.runAction, aiController.configured, displayContent],
  );
  const contextMenu = useContextMenu(contextMenuActions);

  const showEmptyState = !initializing && !activeTab;
  // With a workspace open but no tabs, nudge toward the sidebar tree.
  const folderEmptyHint = workspace !== null && !activeTab;
  // A file tab shows its pane once content has loaded (content != null; the
  // empty string is loaded, not absent), or immediately for images, which carry
  // no text content and render straight from the asset path.
  const showDocument =
    activeFile != null && (activeFile.content != null || isImageFile(activeFile.path));
  // Plugin tabs have no file but always render (the plugin's view).
  const showContent = activeTab?.kind === "plugin" || showDocument;

  return (
    // Safe-area insets pad the whole shell so whatever sits at each edge (the
    // sidebar or the header at the top) clears the status bar and
    // the cutout. The bottom bar and the sidebar add their own floor for the
    // home indicator (see .status-bar and .sidebar-panel).
    <div
      className="flex flex-col h-full bg-[var(--color-surface)]"
      style={{
        paddingTop: "var(--glyph-safe-top)",
        paddingLeft: "var(--glyph-safe-left)",
        paddingRight: "var(--glyph-safe-right)",
      }}
    >
      <AppMenuProvider
        flags={menuFlags}
        handlers={menuHandlers}
        openPalette={palette.openPalette}
        runPluginExporter={runPluginExporter}
      >
        {!isMobile(platform) && <TitleBar />}
        <div className="relative flex flex-1 min-h-0">
          <SidebarDrawerBackdrop />
          <Sidebar
            side="left"
            onOpenPalette={palette.openPalette}
            onOpenSync={modals.openSyncSettings}
          />
          <div className="document-column flex flex-1 min-w-0 flex-col">
            <TabBar
              onToggleAIChat={aiController.configured ? aiController.togglePanel : null}
              aiChatOpen={aiController.panelOpen}
              onOpenPalette={palette.openPalette}
            />
            <AppBanners />
            <div className="flex flex-1 min-h-0">
              {showContent ? (
                <DocumentPane searchOpen={searchOpen} onSearchClose={closeSearch} />
              ) : showEmptyState ? (
                <div className="flex-1">
                  <EmptyState
                    platform={platform}
                    onNewDocument={newDocument}
                    onOpenFile={openFileDialog}
                    onOpenFolder={() => openFolder()}
                    onNewWorkspace={createWorkspace}
                    onNewNote={createNoteInWorkspace}
                    onNewFromView={createDocumentInWorkspace}
                    folderEmpty={folderEmptyHint}
                  />
                </div>
              ) : (
                <div className="flex-1" />
              )}
            </div>
            <StatusBar onOpenSync={modals.openSyncSettings} />
          </div>
          <Sidebar
            side="right"
            onOpenPalette={palette.openPalette}
            onOpenSync={modals.openSyncSettings}
          />
          <AIChatPanel
            open={aiController.panelOpen}
            onClose={aiController.closePanel}
            turns={aiController.chat.turns}
            streaming={aiController.chat.streaming}
            error={aiController.chat.error}
            configured={aiController.configured}
            hasDocument={(displayContent ?? "").length > 0}
            onSend={aiController.chat.send}
            onStop={aiController.chat.stop}
            onClear={aiController.chat.clear}
            onQuickAction={aiController.runAction}
            onReadAloud={tts.available ? tts.speak : undefined}
            speaking={tts.speaking}
            onStopReading={tts.stop}
          />
        </div>
      </AppMenuProvider>

      <MarkdownMounts />
      <PluginContextMenu />

      <ExportToasts
        exporting={exporters.exporting}
        siteProgress={siteExporter.siteProgress}
        notice={exportNotice.notice}
        onDismissNotice={exportNotice.dismissNotice}
      />

      <CommandPalette
        open={palette.open}
        query={palette.query}
        commands={palette.commands}
        onQueryChange={palette.setQuery}
        onClose={palette.close}
      />

      <SearchPanel
        open={workspaceSearch.open}
        query={workspaceSearch.query}
        options={workspaceSearch.options}
        results={workspaceSearch.results}
        searching={workspaceSearch.searching}
        failed={workspaceSearch.failed}
        onQueryChange={workspaceSearch.setQuery}
        onToggleOption={workspaceSearch.toggleOption}
        onClose={workspaceSearch.closePanel}
      />

      <ContextMenu menu={contextMenu.menu} onClose={contextMenu.close} />

      <AppModals modals={modals} />

      <TooltipLayer />
    </div>
  );
}
