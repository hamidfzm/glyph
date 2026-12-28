import { useCallback, useMemo } from "react";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useTabsContext } from "@/contexts/TabsContext";
import type { AppModals } from "@/hooks/useAppModals";
import { useCanSplit } from "@/hooks/useMediaQuery";
import type { MenuEventHandlers } from "@/hooks/useMenuEvents";
import { useSettings } from "@/hooks/useSettings";
import type { ShellControllers } from "@/hooks/useShellControllers";
import { openDocumentation, openReleaseNotes, openReportIssue } from "@/lib/helpLinks";
import { blurEditableView } from "@/lib/plugins/documentViews";
import { nextEditorMode } from "@/lib/settings";
import { closeWindow } from "@/lib/windowCommands";

interface UseMenuHandlersOptions {
  modals: AppModals;
  controllers: ShellControllers;
  /** Open the in-document find bar. */
  onFind: () => void;
  /** Open the vault-wide search overlay. */
  onSearchWorkspace: () => void;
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
    setTabMode,
    saveDocument,
  } = useTabsContext();
  const { aiController, readAloud, printDoc, exporters, siteExporter, copyShareLink, zoomActions } =
    controllers;
  const autoSave = settings.behavior.autoSave;

  const closeActiveTab = useCallback(() => {
    if (activeTabId) closeTab(activeTabId);
  }, [activeTabId, closeTab]);

  // Narrow (phone) viewports drop split from the cycle, so the toggle goes
  // view → edit → view.
  const canSplit = useCanSplit();
  const handleToggleEdit = useCallback(() => {
    if (!activeTabId) return;
    blurEditableView();
    // nextEditorMode treats an undefined mode as view, so no fallback branch
    // is needed at the call site.
    setTabMode(activeTabId, nextEditorMode(activeFile?.mode, canSplit));
  }, [activeTabId, activeFile?.mode, setTabMode, canSplit]);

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

  return useMemo(
    () => ({
      newDocument,
      openFile: openFileDialog,
      openFolder: () => openFolder(),
      newWorkspace: createWorkspace,
      save: handleSave,
      toggleAutoSave: handleToggleAutoSave,
      closeTab: closeActiveTab,
      closeWorkspace,
      closeWindow,
      toggleFilesSidebar: sidebar.toggleFiles,
      toggleOutlineSidebar: sidebar.toggleOutline,
      resetView: sidebar.resetLayout,
      openSettings: modals.openSettings,
      managePlugins: modals.openPlugins,
      find: onFind,
      searchWorkspace: onSearchWorkspace,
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
      aiAction: aiController.runAction,
      aiChat: aiController.togglePanel,
      readAloud: readAloud.toggle,
      // Static external links; module-level refs, so no deps entry needed.
      documentation: openDocumentation,
      releaseNotes: openReleaseNotes,
      reportIssue: openReportIssue,
    }),
    [
      newDocument,
      openFileDialog,
      openFolder,
      createWorkspace,
      handleSave,
      handleToggleAutoSave,
      closeActiveTab,
      closeWorkspace,
      sidebar.toggleFiles,
      sidebar.toggleOutline,
      sidebar.resetLayout,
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
      readAloud.toggle,
    ],
  );
}
