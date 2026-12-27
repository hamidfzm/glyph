import { ChevronRightIcon } from "@/components/icons/ChevronRightIcon";
import { FileTextIcon } from "@/components/icons/FileTextIcon";
import { FolderIcon } from "@/components/icons/FolderIcon";
import { FolderOpenIcon } from "@/components/icons/FolderOpenIcon";
import { ImageIcon } from "@/components/icons/ImageIcon";
import { InlineRenameInput } from "@/components/layout/InlineRenameInput";
import { ROW_CLASS, SELECTED_ROW_CLASS } from "@/components/layout/sidebarRowStyles";
import { PluginIcon } from "@/components/plugins/PluginIcon";
import type { FileTreeDragMove } from "@/hooks/useFileTreeDragMove";
import { isImageFile } from "@/lib/imageExtensions";
import { parentDir, stem } from "@/lib/paths";
import { documentViewFor } from "@/lib/plugins/documentViews";
import type { DocumentViewEntry } from "@/lib/plugins/types";
import type { DirEntry } from "@/lib/tabs";

const INDENT_PX = 12;

const INPUT_CLASS =
  "w-full text-[length:var(--glyph-text-base)] leading-[17px] py-2 px-2 rounded-[7px] bg-[var(--color-surface)] border border-[var(--color-accent)] text-[var(--color-text-primary)] outline-none";

/** A `note` is any file. */
export type EntryEditKind = "note" | "folder";

export interface EntryEditingState {
  path: string;
  kind: EntryEditKind;
  // Open the note after naming. True for fresh creates, false for renames
  // (renaming the open file is handled by re-pointing the existing tab).
  openOnCommit: boolean;
}

export interface FileTreeEntryProps {
  entry: DirEntry;
  depth: number;
  nodes: Map<string, DirEntry[]>;
  expanded: Set<string>;
  activeFilePath?: string;
  onToggle: (path: string) => void;
  onOpenFile: (path: string) => void;
  onContextMenu: (e: React.MouseEvent<HTMLElement>, entry: DirEntry) => void;
  editing: EntryEditingState | null;
  onEditCommit: (editing: EntryEditingState, value: string) => void;
  onEditCancel: (editing: EntryEditingState) => void;
  dnd: FileTreeDragMove;
  /** The document views plugins registered, which bring the icons of their files. */
  views: readonly DocumentViewEntry[];
}

/** One row of the workspace tree: a file button, or a folder button plus its
 *  expanded children. Recurses into itself for subdirectories. */
export function FileTreeEntry(props: FileTreeEntryProps) {
  const { entry, depth, nodes, expanded, activeFilePath, onToggle, onOpenFile, editing, dnd } =
    props;
  // The leading side, so nesting shows in a right-to-left locale too.
  const indentStyle = { paddingInlineStart: `${depth * INDENT_PX + 8}px` };

  if (editing && editing.path === entry.path) {
    return (
      <li>
        <InlineRenameInput
          // Default inline-rename text: the file stem, or the folder name as-is.
          initialValue={editing.kind === "folder" ? entry.name : stem(entry.name)}
          onCommit={(value) => props.onEditCommit(editing, value)}
          onCancel={() => props.onEditCancel(editing)}
          className={INPUT_CLASS}
          style={indentStyle}
        />
      </li>
    );
  }

  if (entry.isDirectory) {
    const isExpanded = expanded.has(entry.path);
    const children = nodes.get(entry.path);
    const isDropTarget = dnd.dropTarget === entry.path;
    return (
      <li>
        <button
          type="button"
          onClick={() => onToggle(entry.path)}
          onContextMenu={(e) => props.onContextMenu(e, entry)}
          {...dnd.dragHandlersFor(entry.path)}
          data-tree-path={entry.path}
          data-tree-drop-dir={entry.path}
          data-drop-target={isDropTarget || undefined}
          className={`w-full text-start text-[length:var(--glyph-text-base)] leading-[17px] py-2 px-2 rounded-[7px] truncate transition-colors ${ROW_CLASS} flex items-center gap-1.5 ${
            isDropTarget
              ? "bg-[var(--glyph-hover)] ring-1 ring-inset ring-[var(--color-accent)]"
              : ""
          }`}
          style={indentStyle}
          title={entry.path}
        >
          <ChevronRightIcon expanded={isExpanded} />
          {isExpanded ? (
            <FolderOpenIcon className="opacity-70" />
          ) : (
            <FolderIcon className="opacity-70" />
          )}
          <span className="truncate">{entry.name}</span>
        </button>
        {isExpanded && children && (
          <ul>
            {children.map((child) => (
              <FileTreeEntry key={child.path} {...props} entry={child} depth={depth + 1} />
            ))}
          </ul>
        )}
      </li>
    );
  }

  const isActive = activeFilePath === entry.path;
  const viewIcon = documentViewFor(entry.name, props.views)?.icon;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpenFile(entry.path)}
        onContextMenu={(e) => props.onContextMenu(e, entry)}
        {...dnd.dragHandlersFor(entry.path)}
        data-tree-path={entry.path}
        data-tree-drop-dir={parentDir(entry.path, entry.path)}
        className={`w-full text-start text-[length:var(--glyph-text-base)] leading-[17px] py-2 px-2 rounded-[7px] truncate transition-colors flex items-center gap-1.5 ${
          isActive ? SELECTED_ROW_CLASS : ROW_CLASS
        }`}
        style={indentStyle}
        title={entry.path}
      >
        <span className="w-3 shrink-0" aria-hidden="true" />
        {viewIcon ? (
          <PluginIcon svg={viewIcon} className={isActive ? "opacity-90" : "opacity-60"} />
        ) : isImageFile(entry.name) ? (
          <ImageIcon className={isActive ? "opacity-90" : "opacity-60"} />
        ) : (
          <FileTextIcon className={isActive ? "opacity-90" : "opacity-60"} />
        )}
        <span className="truncate">{entry.name}</span>
      </button>
    </li>
  );
}
