import { useTranslation } from "react-i18next";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useTabsContext } from "@/contexts/TabsContext";
import type { WorkspaceSearchController } from "@/hooks/useWorkspaceSearch";
import { EdgeExpand } from "./EdgeExpand";
import { FilesPanel } from "./FilesPanel";
import { OutlinePanel } from "./OutlinePanel";
import { SidebarHeader } from "./SidebarHeader";
import { SidebarPanel } from "./SidebarPanel";
import { SyncStatusIndicator } from "./SyncStatusIndicator";
import { WorkspaceIndexWarning } from "./WorkspaceIndexWarning";

interface SidebarProps {
  side: "left" | "right";
  onOpenPalette: () => void;
  // `null` when cloud sync is off, which leaves the files panel without its
  // sync line (same convention as StatusBar).
  onOpenSync: (() => void) | null;
  search: WorkspaceSearchController;
}

// Which physical side each panel occupies and whether it is expanded, for the
// three sidebar layouts. The panel bodies live in FilesPanel / OutlinePanel;
// this component is only the placement.
export function Sidebar({ side, onOpenPalette, onOpenSync, search }: SidebarProps) {
  const { t } = useTranslation("common");
  const { activeTab, workspace, tocEntries } = useTabsContext();
  const {
    filesVisible,
    outlineVisible,
    sidebarLayout,
    swapSidebarSides,
    filesSidebarWidth,
    outlineSidebarWidth,
    setFilesSidebarWidth,
    setOutlineSidebarWidth,
    toggleFiles: onToggleFiles,
    toggleOutline: onToggleOutline,
  } = useSidebarLayoutContext();

  // The files panel follows the window's workspace; the outline follows the
  // active document. With neither there is nothing to show.
  if (!workspace && !activeTab) return null;
  const hasOutlineContent = tocEntries.length > 0;
  const showOutline = outlineVisible && hasOutlineContent;

  // Resolve which physical side each panel sits on. Default Files-left /
  // Outline-right; swap flips both. For non-split layouts the panels live
  // together on the "primary" side (where Files would normally be).
  const filesSide: "left" | "right" = swapSidebarSides ? "right" : "left";
  const outlineSide: "left" | "right" = swapSidebarSides ? "left" : "right";
  const primarySide: "left" | "right" = filesSide;

  const filesEdge = (edgeSide: "left" | "right") => (
    <EdgeExpand
      side={edgeSide}
      onClick={onToggleFiles}
      title={t("sidebar.showFiles")}
      panel="files"
    />
  );
  // The column that holds the files keeps the workspace's name and the search
  // field (and the brand, on phones) above its scrolling blocks, and the index
  // warning and the workspace's sync state below them.
  const filesHead = workspace && (
    <SidebarHeader workspaceRoot={workspace.root} onOpenPalette={onOpenPalette} />
  );
  const filesFoot = (
    <div className="shrink-0 px-3.5">
      <WorkspaceIndexWarning />
      {onOpenSync && (
        <div className="px-2 pt-3 pb-[15px] text-[length:var(--glyph-text-sm)] text-[var(--color-text-secondary)]">
          <SyncStatusIndicator onOpenSync={onOpenSync} />
        </div>
      )}
    </div>
  );
  const outlineEdge = (edgeSide: "left" | "right") => (
    <EdgeExpand
      side={edgeSide}
      onClick={onToggleOutline}
      title={t("sidebar.showOutline")}
      panel="outline"
    />
  );

  if (workspace) {
    if (sidebarLayout === "combined") {
      // Single panel on the primary side, Files + Outline stacked. One panel
      // has one width, so combined mode deliberately resizes (and persists)
      // the Files width; the Outline width only applies in split/beside.
      if (side !== primarySide) return null;
      if (!filesVisible && !showOutline) return filesEdge(primarySide);
      return (
        <SidebarPanel
          width={filesSidebarWidth}
          side={primarySide}
          onWidthCommit={setFilesSidebarWidth}
          header={filesVisible && filesHead}
          footer={filesVisible && filesFoot}
        >
          {filesVisible && <FilesPanel workspace={workspace} search={search} />}
          {showOutline && <OutlinePanel headerSide={primarySide} />}
        </SidebarPanel>
      );
    }

    if (sidebarLayout === "beside") {
      // Two panels next to each other on the primary side. With swap=false the
      // order is Files (outermost) | Outline | content. With swap=true it's
      // content | Outline | Files (still adjacent on the right edge).
      if (side !== primarySide) return null;
      const filesPanel = filesVisible ? (
        <SidebarPanel
          width={filesSidebarWidth}
          side={primarySide}
          onWidthCommit={setFilesSidebarWidth}
          header={filesHead}
          footer={filesFoot}
        >
          <FilesPanel workspace={workspace} search={search} />
        </SidebarPanel>
      ) : (
        filesEdge(primarySide)
      );
      const outlinePanel = showOutline ? (
        <SidebarPanel
          width={outlineSidebarWidth}
          side={primarySide}
          onWidthCommit={setOutlineSidebarWidth}
        >
          <OutlinePanel headerSide={primarySide} />
        </SidebarPanel>
      ) : hasOutlineContent ? (
        outlineEdge(primarySide)
      ) : null;
      // Outermost = Files; inner (toward content) = Outline.
      return (
        <>
          {filesPanel}
          {outlinePanel}
        </>
      );
    }

    // Split layout: Files on filesSide, Outline on outlineSide.
    if (side === filesSide) {
      if (!filesVisible) return filesEdge(filesSide);
      return (
        <SidebarPanel
          width={filesSidebarWidth}
          side={filesSide}
          onWidthCommit={setFilesSidebarWidth}
          header={filesHead}
          footer={filesFoot}
        >
          <FilesPanel workspace={workspace} search={search} />
        </SidebarPanel>
      );
    }
    if (showOutline) {
      return (
        <SidebarPanel
          width={outlineSidebarWidth}
          side={outlineSide}
          onWidthCommit={setOutlineSidebarWidth}
        >
          <OutlinePanel headerSide={outlineSide} />
        </SidebarPanel>
      );
    }
    if (hasOutlineContent) return outlineEdge(outlineSide);
    return null;
  }

  // No workspace: outline is the only sidebar; rendered on the primary side.
  if (side !== primarySide) return null;
  if (showOutline) {
    return (
      <SidebarPanel
        width={outlineSidebarWidth}
        side={primarySide}
        onWidthCommit={setOutlineSidebarWidth}
      >
        <OutlinePanel headerSide={primarySide} />
      </SidebarPanel>
    );
  }
  if (hasOutlineContent) return outlineEdge(primarySide);
  return null;
}
