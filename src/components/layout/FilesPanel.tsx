import { useCallback, useRef } from "react";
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
import { pickMoveDir } from "@/lib/pickers";
import { revealPath } from "@/lib/revealPath";
import type { Workspace } from "@/lib/tabs";
import { FileTree, type FileTreeHandle } from "./FileTree";
import { FilteredFileList } from "./FilteredFileList";
import { PanelHeader } from "./PanelHeader";
import { ToolbarButton } from "./ToolbarButton";

interface FilesPanelProps {
  workspace: Workspace;
  /** Alone in its column, it takes the column's spare height, so the blank
   *  space under a short tree still belongs to the tree. */
  fill?: boolean;
}

/** The Files panel body: the tree's toolbar, the tree (or the list a plugin
 *  filters it to), and the resizable blocks plugins place below it. */
export function FilesPanel({ workspace, fill = false }: FilesPanelProps) {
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
    <div className={`group/panel px-3.5 pb-3 shrink-0 flex flex-col ${fill ? "grow" : ""}`}>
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
            <ToolbarButton title={t("sidebar.closeWorkspace")} onClick={closeWorkspace}>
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
      <PluginFilesBlocks />
    </div>
  );
}
