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
import { lastSegment } from "@/lib/paths";
import { pickMoveDir } from "@/lib/pickers";
import { revealPath } from "@/lib/revealPath";
import type { Workspace } from "@/lib/tabs";
import { FileTree, type FileTreeHandle } from "./FileTree";
import { FilteredFileList } from "./FilteredFileList";
import { PanelHeader } from "./PanelHeader";
import { SidebarBrand } from "./SidebarBrand";
import { SidebarSearch } from "./SidebarSearch";
import { ToolbarButton } from "./ToolbarButton";
import { WorkspaceIndexWarning } from "./WorkspaceIndexWarning";

interface FilesPanelProps {
  workspace: Workspace;
  onOpenPalette: () => void;
}

/** The Files panel body: the brand row, the workspace's name, the search
 *  field, the tree (or the list a plugin filters it to), and the resizable
 *  blocks plugins place below it. */
export function FilesPanel({ workspace, onOpenPalette }: FilesPanelProps) {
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
    <div className="group/panel px-3.5 pb-3 flex flex-col min-h-0">
      <SidebarBrand />
      <div
        className="px-2 py-2.5 text-[length:var(--glyph-text-md)] font-semibold text-[var(--color-text-primary)] truncate"
        title={workspace.root}
      >
        {lastSegment(workspace.root)}
      </div>
      <SidebarSearch onOpen={onOpenPalette} />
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
      {/* The tree is as tall as its rows and scrolls inside its own region
          when the panel is short, so a long file list can't spill over the
          blocks below it. */}
      <div className="min-h-24 overflow-y-auto">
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
      </div>
      <WorkspaceIndexWarning />
      <PluginFilesBlocks />
    </div>
  );
}
