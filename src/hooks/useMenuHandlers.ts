import { useCallback, useMemo } from "react";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useTabsContext } from "@/contexts/TabsContext";
import type { AppModals } from "@/hooks/useAppModals";
import type { FocusMode } from "@/hooks/useFocusMode";
import { useCanSplit } from "@/hooks/useMediaQuery";
import type { MenuEventHandlers } from "@/hooks/useMenuEvents";
import { useSettings } from "@/hooks/useSettings";
import type { ShellControllers } from "@/hooks/useShellControllers";
import { isAppCovered } from "@/lib/appCover";
import { openDocumentation, openReleaseNotes, openReportIssue } from "@/lib/helpLinks";
import { blurEditableView, documentViewFor } from "@/lib/plugins/documentViews";
import { EDITOR_MODE, effectiveEditorMode, nextEditorMode } from "@/lib/settings";
import { closeWindow } from "@/lib/windowCommands";

interface UseMenuHandlersOptions {
  modals: AppModals;
  controllers: ShellControllers;
  /** Open the in-document find bar. */
  onFind: () => void;
  /** Open the vault-wide search in the files sidebar. */
  onSearchWorkspace: () => void;
  focusMode: FocusMode;
}

/**
 * The app's single action bus. `useMenuEvents`, `useMenuShortcuts`, and the
 * command palette all dispatch through this one object, so a command behaves
 * identically however it was invoked.
 */
export function useMenuHandlers({
  modals,
  controllers,
  onFind,
  onSearchWorkspace,
  focusMode,
}: UseMenuHandlersOptions): MenuEventHandlers {
  const { settings, updateSettings } = useSettings();
  const sidebar = useSidebarLayoutContext();
  const {
    activeFile,
    activeTabId,
    openFolder,
    createWorkspace,
    openFileDialog,
    newDocument,
    closeTab,
    closeWorkspace,
    workspace,
    setTabMode,
    saveDocument,
  } = useTabsContext();
  const { aiController, readAloud, printDoc, exporters, siteExporter, copyShareLink, zoomActions } =
    controllers;
  const autoSave = settings.behavior.autoSave;

  const closeActiveTab = useCallback(() => {
    // On macOS the native menu runs this whatever covers the document.
    if (activeTabId && !isAppCovered()) closeTab(activeTabId);
  }, [activeTabId, closeTab]);

  // Narrow (phone) viewports drop split from the cycle, so the toggle goes
  // view → edit → view.
  const canSplit = useCanSplit();
  const handleToggleEdit = useCallback(() => {
    if (!activeTabId) return;
    blurEditableView();
    // A plugin's editable view draws split as edit, so split is no stop for it.
    const leavesOwnEditor =
      activeFile?.mode !== undefined &&
      effectiveEditorMode(activeFile.mode, canSplit) !== EDITOR_MODE.view &&
      documentViewFor(activeFile.path)?.editable;
    setTabMode(
      activeTabId,
      leavesOwnEditor ? EDITOR_MODE.view : nextEditorMode(activeFile?.mode, canSplit),
    );
  }, [activeTabId, activeFile?.mode, activeFile?.path, setTabMode, canSplit]);

  const handleSave = useCallback(() => {
    if (!activeTabId) return;
    const field = blurEditableView();
    saveDocument(activeTabId);
    // Saving mid-sentence must not end the typing.
    field?.focus();
  }, [activeTabId, saveDocument]);

  const handleToggleAutoSave = useCallback(() => {
    updateSettings("behavior.autoSave", !autoSave);
  }, [autoSave, updateSettings]);

  const hasWorkspace = workspace !== null;
  return useMemo(() => {
    // Focus mode hides the panels, so a command that toggles one there means
    // "show me that": it leaves focus mode with the panel open.
    const togglePanel = (toggle: () => void, isShown: boolean) => () => {
      if (!focusMode.active) return toggle();
      focusMode.leave();
      if (!isShown) toggle();
    };
    return {
      newDocument,
      openFile: openFileDialog,
      openFolder: () => openFolder(),
      newWorkspace: createWorkspace,
      save: handleSave,
      toggleAutoSave: handleToggleAutoSave,
      closeTab: closeActiveTab,
      closeWorkspace,
      closeWindow,
      toggleFilesSidebar: () => {
        // Without a folder there is no files panel to leave focus mode for.
        if (focusMode.active && !hasWorkspace) return;
        togglePanel(sidebar.toggleFiles, sidebar.filesVisible)();
      },
      toggleOutlineSidebar: togglePanel(sidebar.toggleOutline, sidebar.outlineVisible),
      toggleFocusMode: focusMode.toggle,
      resetView: () => {
        focusMode.leave();
        sidebar.resetLayout();
      },
      openSettings: modals.openSettings,
      managePlugins: modals.openPlugins,
      find: onFind,
      searchWorkspace: () => {
        // A dialog refuses the search, which then has nothing to show.
        if (hasWorkspace && !isAppCovered()) focusMode.leave();
        onSearchWorkspace();
      },
      toggleEdit: handleToggleEdit,
      print: printDoc,
      exportHtml: exporters.exportHtml,
      exportDocx: exporters.exportDocx,
      exportEpub: exporters.exportEpub,
      exportPdf: exporters.exportPdf,
      exportWebsite: siteExporter.exportWebsite,
      copyShareLink,
      workspaceSettings: modals.openWorkspaceSettings,
      zoomIn: () => zoomActions?.zoomIn(),
      zoomOut: () => zoomActions?.zoomOut(),
      zoomReset: () => zoomActions?.zoomReset(),
      aiAction: (action: string, selection?: string) => {
        focusMode.leave();
        aiController.runAction(action, selection);
      },
      aiChat: togglePanel(aiController.togglePanel, aiController.panelOpen),
      readAloud: readAloud.toggle,
      // Static external links; module-level refs, so no deps entry needed.
      documentation: openDocumentation,
      releaseNotes: openReleaseNotes,
      reportIssue: openReportIssue,
    };
  }, [
    newDocument,
    openFileDialog,
    openFolder,
    createWorkspace,
    handleSave,
    handleToggleAutoSave,
    closeActiveTab,
    closeWorkspace,
    sidebar.toggleFiles,
    sidebar.filesVisible,
    sidebar.toggleOutline,
    sidebar.outlineVisible,
    sidebar.resetLayout,
    focusMode,
    hasWorkspace,
    modals.openSettings,
    modals.openPlugins,
    modals.openWorkspaceSettings,
    onFind,
    onSearchWorkspace,
    handleToggleEdit,
    printDoc,
    exporters.exportHtml,
    exporters.exportDocx,
    exporters.exportEpub,
    exporters.exportPdf,
    siteExporter.exportWebsite,
    copyShareLink,
    zoomActions,
    aiController.runAction,
    aiController.togglePanel,
    aiController.panelOpen,
    readAloud.toggle,
  ]);
}
