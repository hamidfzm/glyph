import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import type { UnsavedChoice } from "@/components/modals/UnsavedChangesModal";
import { useDiskReload } from "@/hooks/useDiskReload";
import { useDocumentEdits } from "@/hooks/useDocumentEdits";
import { useDocumentSave } from "@/hooks/useDocumentSave";
import { useNavigationHistory } from "@/hooks/useNavigationHistory";
import { useOpenDocument } from "@/hooks/useOpenDocument";
import { useOpenRequests } from "@/hooks/useOpenRequests";
import { useRelocation } from "@/hooks/useRelocation";
import { useSelfSaveTracker } from "@/hooks/useSelfSaveTracker";
import { useTabEvents } from "@/hooks/useTabEvents";
import { useTabStrip } from "@/hooks/useTabStrip";
import { useTabsSession } from "@/hooks/useTabsSession";
import { useWorkspaceIndex } from "@/hooks/useWorkspaceIndex";
import { useWorkspaceLifecycle } from "@/hooks/useWorkspaceLifecycle";
import type { WorkspaceNotice } from "@/hooks/useWorkspaceNotice";
import { useWorkspaceSession, type WorkspaceSessionApi } from "@/hooks/useWorkspaceSession";
import { useWorkspaceTree } from "@/hooks/useWorkspaceTree";
import { useWriteQueue } from "@/hooks/useWriteQueue";
import { isCliExportProcess } from "@/lib/cliExport";
import { basename, isPathInside, movedPath } from "@/lib/paths";
import { blurEditableView, type CreatableView } from "@/lib/plugins/documentViews";
import { closeOverlays } from "@/lib/plugins/overlays";
import { EDITOR_MODE, type EditorMode } from "@/lib/settings";
import { type FileTab, fileTabs, type PersistedTab, removeTabs } from "@/lib/tabs";
import type { RelinkRequest } from "@/lib/vault";

// Also the most workspaces the backend grants at launch (`grants.rs`).
const MAX_RECENT = 10;

interface UseTabsOptions {
  reopenLastFile: boolean;
  openTabs: PersistedTab[] | string[]; // legacy: string[] = file-only persistence
  activeTabPath: string;
  recentFiles: string[];
  recentWorkspaces: string[];
  autoReload: boolean;
  autoSave: boolean;
  defaultEditorMode: EditorMode;
  onSettingsChange: (key: string, value: unknown) => void;
  // Only consulted with autosave off (#563).
  confirmUnsaved: (paths: string[]) => Promise<UnsavedChoice>;
  // Shown before a rename or move rewrites links, or breaks some (#711, #1018).
  confirmRelink: (request: RelinkRequest) => Promise<boolean>;
  // Session restore waits for plugins to register their file types.
  pluginsReady?: boolean;
  // The plugin tab views registered right now, by `contributionKey`.
  tabViews?: ReadonlySet<string>;
  // Called to surface a workspace notice (see #262): a refusal (a folder nested
  // inside another Glyph workspace) or a `persistent` warning (a folder opened
  // despite sitting inside a parent git repo). The provider surfaces it as a
  // banner.
  onWorkspaceNotice: (notice: WorkspaceNotice, options?: { persistent?: boolean }) => void;
}

/**
 * The window's documents: the tab strip, its single folder workspace, and the
 * lifecycle that ties them together. Each concern lives in its own hook:
 * `useTabStrip`, `useWorkspaceTree`, `useWorkspaceIndex`, `useOpenDocument`,
 * `useWriteQueue`, `useDocumentSave`, `useDocumentEdits`, `useDiskReload`,
 * `useRelocation`, `useWorkspaceLifecycle`, `useOpenRequests`,
 * `useTabsSession`, `useWorkspaceSession`, `useTabEvents`. This hook wires
 * them together and owns only the operations that touch more than one.
 */
export function useTabs(options: UseTabsOptions) {
  const { t } = useTranslation("workspace");
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const {
    setState,
    stateRef,
    tabs,
    activeTab,
    activeTabId,
    activeFile,
    setActiveTab,
    activateTabByPath,
    moveTab,
    moveActiveTab,
    updateActiveFile,
    setTabMode,
    updateEditContent,
    saveScrollPosition,
    getScrollPosition,
    forgetScroll,
    withActiveTab,
  } = useTabStrip();

  // The navigation history follows renames too; it is wired up further down
  // (it needs the session and document hooks), hence the ref.
  const repointHistoryRef = useRef<(oldPath: string, newPath: string) => void>(() => {});

  // Re-point every open file tab under `oldPath` to its location under
  // `newPath`, moving the file watchers along. Used by rename and move.
  // Call only inside a relocation's write-queue turn (useRelocation): saves rely on no path changing mid-write.
  const repointOpenFiles = useCallback(
    (oldPath: string, newPath: string) => {
      repointHistoryRef.current(oldPath, newPath);
      for (const tab of stateRef.current.tabs) {
        if (tab.kind !== "file" || !isPathInside(tab.file.path, oldPath)) continue;
        invoke("unwatch_file", { path: tab.file.path }).catch(() => {});
        invoke("watch_file", { path: movedPath(tab.file.path, oldPath, newPath) }).catch(() => {});
      }
      setState((prev) => ({
        ...prev,
        tabs: prev.tabs.map((tab) => {
          if (tab.kind !== "file" || !isPathInside(tab.file.path, oldPath)) return tab;
          return {
            ...tab,
            file: { ...tab.file, path: movedPath(tab.file.path, oldPath, newPath) },
          };
        }),
      }));
    },
    [setState, stateRef],
  );

  const {
    workspace,
    workspaceRef,
    openTree,
    clearTree,
    refreshLoadedDirs,
    toggleExpand,
    collapseAll,
    expandAll,
    createEntry,
    refreshAfterRename,
    duplicatePath,
    refreshAfterMove,
    deleteEntry,
  } = useWorkspaceTree({ repointOpenFiles, onWorkspaceNotice: options.onWorkspaceNotice });

  const {
    workspaceFiles,
    snapshot,
    indexStatus,
    scanWorkspace,
    refreshIndexes,
    clearIndexes,
    resetStatus,
  } = useWorkspaceIndex({
    workspaceRoot: workspace?.root ?? null,
    onWorkspaceNotice: options.onWorkspaceNotice,
  });

  const { markSelfSave, selfSaveCount } = useSelfSaveTracker();

  const remember = useCallback((list: "recentFiles" | "recentWorkspaces", path: string) => {
    // A headless export must not rewrite the user's recent files with the
    // document it was asked to render.
    if (isCliExportProcess()) return;
    const current = optionsRef.current[list] ?? [];
    const updated = [path, ...current.filter((f) => f !== path)].slice(0, MAX_RECENT);
    optionsRef.current.onSettingsChange(`behavior.${list}`, updated);
  }, []);
  const addToRecent = useCallback((path: string) => remember("recentFiles", path), [remember]);
  const addToRecentWorkspaces = useCallback(
    (root: string) => remember("recentWorkspaces", root),
    [remember],
  );

  const getDefaultEditorMode = useCallback(() => optionsRef.current.defaultEditorMode, []);

  const { openFile, newDocument, openPluginTab, openFileDialog } = useOpenDocument({
    stateRef,
    setState,
    workspaceRef,
    withActiveTab,
    addToRecent,
    getDefaultEditorMode,
    onWorkspaceNotice: options.onWorkspaceNotice,
  });

  const getWorkspaceRoot = useCallback(() => workspaceRef.current?.root ?? null, [workspaceRef]);

  // One queue for every document write and every rename or move, so a save, a
  // programmatic edit and a relocation of the same file can never overlap.
  const { enqueueWrite, enqueueRelocation, writesSettled } = useWriteQueue();

  const { saveDocument, saveUntilClean } = useDocumentSave({
    stateRef,
    setState,
    updateActiveFile,
    addToRecent,
    getWorkspaceRoot,
    onWorkspaceNotice: options.onWorkspaceNotice,
    markSelfSave,
    enqueueWrite,
  });

  const { toggleTask, commitEdit, editFencedBlock, undoEdit, redoEdit, forgetHistory } =
    useDocumentEdits({
      stateRef,
      updateActiveFile,
      markSelfSave,
      enqueueWrite,
    });

  const reloadFromDisk = useDiskReload({ setState, forgetHistory, selfSaveCount });

  const { renamePath, movePath } = useRelocation({
    stateRef,
    workspaceRef,
    saveUntilClean,
    enqueueRelocation,
    markSelfSave,
    reloadFromDisk,
    refreshIndexes,
    refreshAfterRename,
    refreshAfterMove,
    confirmRelink: options.confirmRelink,
    onWorkspaceNotice: options.onWorkspaceNotice,
  });

  // The single close coordinator: every destructive lifecycle path (tab close,
  // workspace close/replace, window close) flushes through it. `inScope` is
  // asked again each round, so a tab that joins the closing set meanwhile (one
  // opened inside a workspace being closed) is saved too.
  const flushForClose = useCallback(
    async (inScope?: (tab: FileTab) => boolean): Promise<boolean> => {
      // A plugin overlay can hold an edit of its own (a drawing being edited).
      // Closing it runs its cleanups now, which save into the tabs, and the
      // writes they start finish before the tabs are checked.
      const closedOverlay = flushSync(closeOverlays);
      if (closedOverlay) await writesSettled();
      const dirtyTabs = () => {
        // Text in a plugin view's field joins its tab as the field loses focus.
        // Asked each round, since the user can type there while a save runs.
        blurEditableView()?.focus();
        return fileTabs(stateRef.current).filter(
          (tab) => tab.file.dirty && (!inScope || inScope(tab)),
        );
      };
      const dirty = dirtyTabs();
      if (dirty.length === 0) return true;

      // With autosave off the user decides when a file hits disk (#563).
      if (!optionsRef.current.autoSave) {
        const choice = await optionsRef.current.confirmUnsaved(dirty.map((tab) => tab.file.path));
        if (choice === "cancel") return false;
        if (choice === "discard") return true;
      }

      // The prompt is open for an unbounded time and a write can be slow, so
      // this saves what is dirty now and again after each round, until the
      // text on disk is every tab's latest.
      const unsaved = await saveUntilClean(dirtyTabs);
      if (unsaved.length === 0) return true;

      // Some documents couldn't be saved; closing now would drop those edits,
      // so confirm an explicit discard.
      const files = unsaved.map((tab) => `• ${basename(tab.file.path)}`).join("\n");
      return ask(t("unsavedChanges.message", { files }), {
        title: t("unsavedChanges.title"),
        kind: "warning",
        okLabel: t("unsavedChanges.discard"),
        cancelLabel: t("unsavedChanges.cancel"),
      });
    },
    [saveUntilClean, stateRef, t, writesSettled],
  );

  // Filled after `useWorkspaceSession` below; the lifecycle needs the capture/
  // restore pair before the session hook (which needs `initializing`) can run.
  const sessionRef = useRef<WorkspaceSessionApi | null>(null);

  const { openFolder, openWorkspace, createWorkspace, closeWorkspace } = useWorkspaceLifecycle({
    setState,
    workspaceRef,
    openTree,
    clearTree,
    scanWorkspace,
    clearIndexes,
    resetStatus,
    flushForClose,
    openFile,
    forgetScroll,
    forgetHistory,
    addToRecentWorkspaces,
    onWorkspaceNotice: options.onWorkspaceNotice,
    sessionRef,
  });

  const createNote = useCallback((dir: string) => createEntry(dir, "note"), [createEntry]);
  const createFromView = useCallback(
    ({ extensions: [extension], create: { content } }: CreatableView, dir: string) =>
      createEntry(dir, { extension, content }),
    [createEntry],
  );
  const createFolder = useCallback((dir: string) => createEntry(dir, "folder"), [createEntry]);

  // Create a document at the workspace root and open it in edit mode: it is
  // empty, so the read-only view (which plugin documents default to) would have
  // nothing to show.
  const createInWorkspace = useCallback(
    async (create: (root: string) => Promise<string | null>) => {
      const ws = workspaceRef.current;
      if (!ws) return;
      const path = await create(ws.root);
      if (!path) return;
      const id = await openFile(path);
      setState((prev) => ({
        ...prev,
        tabs: prev.tabs.map((tab) =>
          tab.kind === "file" && tab.id === id
            ? {
                ...tab,
                file: { ...tab.file, mode: EDITOR_MODE.edit, editContent: tab.file.content },
              }
            : tab,
        ),
      }));
    },
    [openFile, setState, workspaceRef],
  );

  const createNoteInWorkspace = useCallback(
    () => createInWorkspace(createNote),
    [createInWorkspace, createNote],
  );
  const createDocumentInWorkspace = useCallback(
    (view: CreatableView) => createInWorkspace((root) => createFromView(view, root)),
    [createInWorkspace, createFromView],
  );

  // Delete a note/folder after confirming, then close any tabs under it.
  const deletePath = useCallback(
    async (path: string): Promise<boolean> => {
      if (!(await deleteEntry(path))) return false;
      setState((prev) => {
        const removedIds = new Set<string>();
        for (const tab of prev.tabs) {
          if (tab.kind === "file" && isPathInside(tab.file.path, path)) {
            invoke("unwatch_file", { path: tab.file.path }).catch(() => {});
            forgetScroll(tab.id);
            forgetHistory(tab.id);
            removedIds.add(tab.id);
          }
        }
        return removeTabs(prev, removedIds);
      });
      return true;
    },
    [deleteEntry, forgetHistory, forgetScroll, setState],
  );

  // One flush for the whole batch, so a cancelled save leaves every tab of the
  // set open instead of the ones already walked past. Returns whether the tabs
  // actually closed, so a caller that follows up on the close (moving a note to
  // a new window) can abort when the user cancels the unsaved-changes prompt.
  const closeTabs = useCallback(
    async (ids: string[]): Promise<boolean> => {
      if (ids.length === 0) return true;
      const closing = new Set(ids);
      if (!(await flushForClose((tab) => closing.has(tab.id)))) return false;
      setState((prev) => {
        const removedIds = new Set<string>();
        for (const id of ids) {
          const tab = prev.tabs.find((candidate) => candidate.id === id);
          if (!tab) continue;
          if (tab.kind === "file") {
            invoke("unwatch_file", { path: tab.file.path }).catch(() => {});
          }
          forgetScroll(id);
          forgetHistory(id);
          removedIds.add(id);
        }
        return removeTabs(prev, removedIds);
      });
      return true;
    },
    [flushForClose, forgetHistory, forgetScroll, setState],
  );

  const closeTab = useCallback((id: string) => closeTabs([id]), [closeTabs]);

  const { openStartupRequests } = useOpenRequests({ openFile, openFolder });

  const { initializing } = useTabsSession({
    optionsRef,
    tabs,
    activeTab,
    workspace,
    workspaceRef,
    openFile,
    openFolder,
    activateTabByPath,
    openStartupRequests,
    pluginsReady: options.pluginsReady ?? true,
  });

  const { captureSession, restoreSession, flushSessionForClose } = useWorkspaceSession({
    stateRef,
    workspaceRef,
    tabs,
    activeTab,
    workspace,
    initializing,
    getScrollPosition,
    openFile,
    openPluginTab,
    activateTabByPath,
  });
  sessionRef.current = { captureSession, restoreSession };

  const { navigateBack, navigateForward, repointHistory, forgetPluginViews } = useNavigationHistory(
    {
      activeTab,
      initializing,
      workspaceRoot: workspace?.root ?? null,
      openFile,
      openPluginTab,
      getScrollPosition,
    },
  );
  repointHistoryRef.current = repointHistory;

  const refreshWorkspace = useCallback(
    async (root: string) => {
      const isCurrent = () => workspaceRef.current?.root === root;
      await Promise.all([refreshLoadedDirs(root), refreshIndexes(root, isCurrent)]);
    },
    [refreshIndexes, refreshLoadedDirs, workspaceRef],
  );

  const isAutoReloadEnabled = useCallback(() => optionsRef.current.autoReload, []);

  useTabEvents({
    stateRef,
    workspaceRef,
    isAutoReloadEnabled,
    reloadFromDisk,
    refreshTree: refreshLoadedDirs,
    refreshWorkspace,
  });

  // A plugin tab cannot outlive its view: its plugin was turned off, or a
  // restored session names one that is gone. History forgets the view too, or
  // Back would keep landing on a tab that closes at once. Waits for the
  // startup load, so a tab restored before its plugin activates is kept.
  const { tabViews, pluginsReady = true } = options;
  useEffect(() => {
    if (!pluginsReady || !tabViews) return;
    forgetPluginViews((view) => tabViews.has(view));
    const orphaned = tabs.filter((tab) => tab.kind === "plugin" && !tabViews.has(tab.view));
    const orphanedIds = new Set(orphaned.map((tab) => tab.id));
    setState((prev) => removeTabs(prev, orphanedIds));
  }, [tabs, tabViews, pluginsReady, forgetPluginViews, setState]);

  return {
    tabs,
    activeTab,
    activeTabId,
    activeFile,
    initializing,
    workspace,
    snapshot,
    workspaceFiles,
    indexStatus,
    openFile,
    newDocument,
    openFolder,
    openWorkspace,
    createWorkspace,
    openPluginTab,
    closeWorkspace,
    toggleExpand,
    createNote,
    createNoteInWorkspace,
    createDocumentInWorkspace,
    createFromView,
    createFolder,
    commitEdit,
    renamePath,
    duplicatePath,
    movePath,
    collapseAll,
    expandAll,
    deletePath,
    closeTab,
    closeTabs,
    flushForClose,
    flushSessionForClose,
    setActiveTab,
    moveTab,
    moveActiveTab,
    navigateBack,
    navigateForward,
    setTabMode,
    updateEditContent,
    saveDocument,
    toggleTask,
    editFencedBlock,
    undoEdit,
    redoEdit,
    saveScrollPosition,
    openFileDialog,
  };
}
