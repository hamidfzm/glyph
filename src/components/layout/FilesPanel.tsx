import { useCallback, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { CollapseAllIcon } from "@/components/icons/CollapseAllIcon";
import { ExpandAllIcon } from "@/components/icons/ExpandAllIcon";
import { NewFolderIcon } from "@/components/icons/NewFolderIcon";
import { NewNoteIcon } from "@/components/icons/NewNoteIcon";
import { PluginFilesBlocks } from "@/components/plugins/PluginFilesBlocks";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useTabsContext } from "@/contexts/TabsContext";
import { useOpenInNewWindow } from "@/hooks/useOpenInNewWindow";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import type { WorkspaceSearchController } from "@/hooks/useWorkspaceSearch";
import { pickMoveDir } from "@/lib/pickers";
import { revealPath } from "@/lib/revealPath";
import type { Workspace } from "@/lib/tabs";
import { FileTree, type FileTreeHandle } from "./FileTree";
import { FilteredFileList } from "./FilteredFileList";
import { WorkspaceSearch } from "./lazyWorkspaceSearch";
import { PanelHeader } from "./PanelHeader";
import { ToolbarButton } from "./ToolbarButton";

/** The slowest double click Windows can be set to. */
const DOUBLE_CLICK_MS = 900;

interface FilesPanelProps {
  workspace: Workspace;
  search: WorkspaceSearchController;
}

/** The Files panel body: the tree's toolbar, the tree (or the list a plugin
 *  filters it to, or the workspace search), and the resizable blocks plugins
 *  place below it. */
export function FilesPanel({ workspace, search }: FilesPanelProps) {
  const { t } = useTranslation("common");
  const {
    activeFile,
    toggleExpand,
    openFile,
    closeWorkspace,
    createNote,
    createCanvas,
    createFolder,
    renamePath,
    duplicatePath,
    movePath,
    collapseAll,
    expandAll,
    deletePath,
  } = useTabsContext();
  const { compact, closeCompactPanels } = useSidebarLayoutContext();
  const openInNewWindow = useOpenInNewWindow();
  const fileTreeRef = useRef<FileTreeHandle>(null);
  const filters = useRegistryEntries(usePluginsOptional()?.fileTreeFilters ?? null);
  const filter = filters.at(-1);
  const panelRef = useRef<HTMLDivElement>(null);
  const { closePanel: closeSearch } = search;

  // A tag picked while the search is open asks for its own list of files.
  const filterLabel = filter?.label;
  const shownFilterRef = useRef(filterLabel);
  useEffect(() => {
    if (filterLabel !== undefined && filterLabel !== shownFilterRef.current) closeSearch();
    shownFilterRef.current = filterLabel;
  }, [filterLabel, closeSearch]);

  // The tree's own close button comes up right where the search's was.
  const searchClosedAtRef = useRef(Number.NEGATIVE_INFINITY);
  const handleCloseWorkspace = () => {
    if (performance.now() - searchClosedAtRef.current > DOUBLE_CLICK_MS) closeWorkspace();
  };

  // The focused field goes away with the search, so the focus moves on to the
  // files: the open one, or the first.
  const handleCloseSearch = () => {
    flushSync(closeSearch);
    searchClosedAtRef.current = performance.now();
    const panel = panelRef.current;
    const openRow = `[data-tree-path="${CSS.escape(activeFile?.path ?? "")}"]`;
    const row =
      panel?.querySelector<HTMLElement>(openRow) ??
      panel?.querySelector<HTMLElement>("[data-tree-path]");
    row?.focus();
  };

  // On a phone the sidebar is a drawer over the document, so opening a file
  // dismisses it, otherwise the freshly opened doc stays hidden behind it.
  const handleOpenFile = useCallback(
    (path: string) => {
      openFile(path);
      if (compact) closeCompactPanels();
    },
    [openFile, compact, closeCompactPanels],
  );

  // "Move to…": pick a destination folder (within the workspace), then relocate.
  const handleMove = useCallback(
    async (from: string) => {
      // A root the backend no longer resolves is refused before a dialog opens.
      const dir = await pickMoveDir(workspace.root).catch((err) => {
        console.error("Failed to pick a move destination:", err);
        return null;
      });
      if (typeof dir === "string") movePath(from, dir);
    },
    [movePath, workspace.root],
  );

  return (
    <div ref={panelRef} className="group/panel px-3.5 pb-3 shrink-0 flex flex-col">
      {search.open ? (
        <WorkspaceSearch
          workspaceRoot={workspace.root}
          search={search}
          onClose={handleCloseSearch}
        />
      ) : (
        <>
          <PanelHeader
            label={t("sidebar.files")}
            actions={
              <>
                {/* Create and expand/collapse act on the tree, which a filter
                replaces, so they only show alongside it. */}
                {!filter && (
                  <>
                    <ToolbarButton
                      title={t("sidebar.newNote")}
                      onClick={() => fileTreeRef.current?.createNote()}
                    >
                      <NewNoteIcon />
                    </ToolbarButton>
                    <ToolbarButton
                      title={t("sidebar.newFolder")}
                      onClick={() => fileTreeRef.current?.createFolder()}
                    >
                      <NewFolderIcon />
                    </ToolbarButton>
                    {workspace.expanded.size > 0 ? (
                      <ToolbarButton title={t("sidebar.collapseAll")} onClick={() => collapseAll()}>
                        <CollapseAllIcon />
                      </ToolbarButton>
                    ) : (
                      <ToolbarButton title={t("sidebar.expandAll")} onClick={() => expandAll()}>
                        <ExpandAllIcon />
                      </ToolbarButton>
                    )}
                  </>
                )}
                <ToolbarButton title={t("sidebar.closeWorkspace")} onClick={handleCloseWorkspace}>
                  <CloseIcon size={14} />
                </ToolbarButton>
              </>
            }
          />
          {filter ? (
            <FilteredFileList
              label={filter.label}
              paths={filter.paths}
              workspaceRoot={workspace.root}
              activeFilePath={activeFile?.path}
              onOpen={handleOpenFile}
              onClear={filter.onClear}
            />
          ) : (
            <FileTree
              ref={fileTreeRef}
              root={workspace.root}
              nodes={workspace.nodes}
              expanded={workspace.expanded}
              activeFilePath={activeFile?.path}
              onToggle={toggleExpand}
              onOpenFile={handleOpenFile}
              onOpenInNewWindow={openInNewWindow}
              onCreateNote={createNote}
              onCreateCanvas={createCanvas}
              onCreateFolder={createFolder}
              onRename={renamePath}
              onDuplicate={duplicatePath}
              onMove={handleMove}
              onMoveEntry={movePath}
              onReveal={revealPath}
              onDelete={deletePath}
            />
          )}
        </>
      )}
      <PluginFilesBlocks />
    </div>
  );
}
