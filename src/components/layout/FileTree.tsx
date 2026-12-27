import { forwardRef, useCallback, useImperativeHandle, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ContextMenu, type ContextMenuModel } from "@/components/menu/ContextMenu";
import { useFileTreeDragMove } from "@/hooks/useFileTreeDragMove";
import { useFileTreeInlineEdit } from "@/hooks/useFileTreeInlineEdit";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { contextMenuPoint } from "@/lib/contextMenuPoint";
import { isEditableTarget } from "@/lib/editableTarget";
import { lastSegment, parentDir } from "@/lib/paths";
import { type CreatableView, creatableViews, documentViews } from "@/lib/plugins/documentViews";
import { registeredExtensions } from "@/lib/plugins/fileTypes";
import type { DirEntry } from "@/lib/tabs";
import {
  type EntryEditingState,
  type EntryEditKind,
  FileTreeEntry,
  type FileTreeEntryProps,
} from "./FileTreeEntry";
import { buildFileTreeMenu, type FileTreeMenuTarget } from "./fileTreeMenu";

interface FileTreeProps {
  root: string;
  nodes: Map<string, DirEntry[]>;
  expanded: Set<string>;
  activeFilePath?: string;
  onToggle: (path: string) => void;
  onOpenFile: (path: string) => void;
  // Open a note in its own OS window (moving it there when it is open here).
  onOpenInNewWindow: (path: string) => void;
  // Create an untitled note, plugin document, or folder inside `dir`; resolves to the new path.
  onCreateNote: (dir: string) => Promise<string | null>;
  onCreateFromView: (view: CreatableView, dir: string) => Promise<string | null>;
  onCreateFolder: (dir: string) => Promise<string | null>;
  // Rename an entry to the inline-typed name, which may end in one of
  // `extensions`, the plugin file types; resolves to the final path.
  onRename: (path: string, newName: string, extensions: string[]) => Promise<string | null>;
  // Duplicate an entry next to itself; resolves to the new path.
  onDuplicate: (path: string) => Promise<string | null>;
  // Move an entry: prompt for a destination folder, then relocate it.
  onMove: (path: string) => void;
  // Move an entry into `toDir` directly (drag-and-drop; no picker).
  onMoveEntry: (from: string, toDir: string) => void;
  // Reveal an entry in the OS file manager.
  onReveal: (path: string) => void;
  // Delete a note/folder (confirms first); resolves true when removed.
  onDelete: (path: string) => Promise<boolean>;
}

/** Imperative handle so the panel toolbar can create at the workspace root. */
export interface FileTreeHandle {
  createNote: () => void;
  createFolder: () => void;
}

export const FileTree = forwardRef<FileTreeHandle, FileTreeProps>(function FileTree(
  {
    root,
    nodes,
    expanded,
    activeFilePath,
    onToggle,
    onOpenFile,
    onOpenInNewWindow,
    onCreateNote,
    onCreateFromView,
    onCreateFolder,
    onRename,
    onDuplicate,
    onMove,
    onMoveEntry,
    onReveal,
    onDelete,
  },
  ref,
) {
  const { t } = useTranslation("common");
  const entries = nodes.get(root) ?? [];
  const [contextMenu, setContextMenu] = useState<FileTreeMenuTarget | null>(null);
  const { treeRef, editing, beginEdit, endEdit, followRename, handleFocus, handleBlur } =
    useFileTreeInlineEdit();
  const closeMenu = useCallback(() => setContextMenu(null), []);
  const dnd = useFileTreeDragMove(root, onMoveEntry);

  // Enter inline-naming for a freshly-created entry (null = creation failed).
  const beginNaming = useCallback(
    (path: string | null, kind: EntryEditKind) => {
      if (path) beginEdit({ path, kind, openOnCommit: true });
    },
    [beginEdit],
  );

  const startCreate = useCallback(
    async (kind: EntryEditKind, dir: string) => {
      const create = kind === "note" ? onCreateNote : onCreateFolder;
      beginNaming(await create(dir), kind);
    },
    [onCreateNote, onCreateFolder, beginNaming],
  );

  const startCreateFromView = useCallback(
    async (view: CreatableView, dir: string) => {
      beginNaming(await onCreateFromView(view, dir), "note");
    },
    [onCreateFromView, beginNaming],
  );

  useImperativeHandle(
    ref,
    () => ({
      createNote: () => startCreate("note", root),
      createFolder: () => startCreate("folder", root),
    }),
    [startCreate, root],
  );

  const startRename = useCallback(
    (path: string, isDir: boolean) => {
      beginEdit({ path, kind: isDir ? "folder" : "note", openOnCommit: false });
    },
    [beginEdit],
  );

  // Copy the entry's path: relative to the workspace root, or absolute.
  const copyPath = useCallback(
    (path: string, absolute: boolean) => {
      const relative = path.startsWith(root)
        ? path.slice(root.length).replace(/^[\\/]+/, "")
        : path;
      void navigator.clipboard.writeText(absolute ? path : relative).catch(() => undefined);
    },
    [root],
  );

  // Commit the inline name. An empty name keeps the collision-safe default
  // ("Untitled.md"); a freshly-created note is opened so creation lands on
  // content (renames don't re-open; the open tab is re-pointed instead).
  const handleEditCommit = useCallback(
    async ({ path, kind, openOnCommit }: EntryEditingState, value: string) => {
      endEdit(path);
      const name = value.trim();
      if (name) {
        const finalPath = await onRename(path, name, registeredExtensions());
        if (finalPath) followRename(path, finalPath);
        if (kind !== "folder" && openOnCommit) onOpenFile(finalPath ?? path);
      } else if (kind !== "folder" && openOnCommit) {
        onOpenFile(path);
      }
    },
    [endEdit, followRename, onRename, onOpenFile],
  );

  const handleEditCancel = useCallback(
    ({ path, kind, openOnCommit }: EntryEditingState) => {
      endEdit(path);
      if (kind !== "folder" && openOnCommit) onOpenFile(path);
    },
    [endEdit, onOpenFile],
  );

  const handleEntryContextMenu = useCallback(
    (e: React.MouseEvent<HTMLElement>, entry: DirEntry) => {
      e.preventDefault();
      const placement = { ...contextMenuPoint(e), trigger: e.currentTarget, label: entry.name };
      if (entry.isDirectory) {
        setContextMenu({
          ...placement,
          dir: entry.path,
          entryPath: entry.path,
          entryIsDir: true,
        });
      } else {
        setContextMenu({
          ...placement,
          dir: parentDir(entry.path, root),
          filePath: entry.path,
          entryPath: entry.path,
          entryIsDir: false,
        });
      }
    },
    [root],
  );

  // Empty area below the entries: create at the workspace root. Entry rows
  // preventDefault first, so this only fires for genuinely empty space. The
  // inline name field keeps its native menu, and its focus, whose loss commits it.
  const handleRootContextMenu = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (e.defaultPrevented || isEditableTarget(e.target)) return;
      e.preventDefault();
      setContextMenu({
        ...contextMenuPoint(e),
        trigger: e.currentTarget,
        label: lastSegment(root),
        dir: root,
      });
    },
    [root],
  );

  // The Enter that ended an inline edit must not press the row it moved focus to.
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && e.repeat) e.preventDefault();
  };

  const views = useRegistryEntries(documentViews);
  const menu = useMemo<ContextMenuModel | null>(() => {
    if (!contextMenu) return null;
    return buildFileTreeMenu(
      contextMenu,
      {
        onOpenFile,
        onOpenInNewWindow,
        onCreate: startCreate,
        onCreateFromView: startCreateFromView,
        onStartRename: startRename,
        onDuplicate,
        onMove,
        onCopyPath: copyPath,
        onReveal,
        onDelete,
      },
      creatableViews(views),
      t,
    );
  }, [
    contextMenu,
    onOpenFile,
    onOpenInNewWindow,
    onDelete,
    onDuplicate,
    onMove,
    onReveal,
    startCreate,
    startCreateFromView,
    startRename,
    copyPath,
    views,
    t,
  ]);

  const childProps: Omit<FileTreeEntryProps, "entry" | "depth"> = {
    nodes,
    expanded,
    activeFilePath,
    onToggle,
    onOpenFile,
    onContextMenu: handleEntryContextMenu,
    editing,
    onEditCommit: handleEditCommit,
    onEditCancel: handleEditCancel,
    dnd,
    views,
  };

  // The empty area below the entries is the drop target for the workspace
  // root; the hook's hit-testing only counts it when the pointer is over the
  // container itself, so the gaps between rows don't flash the whole tree.
  const isRootDropTarget = dnd.dropTarget === root;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: container only suppresses the native menu for empty-area right-clicks and a held Enter, and tracks focus; drops land here via pointer hit-testing, and keyboard users reach both actions via the menu on focusable rows
    <div
      ref={treeRef}
      data-filetree-root
      data-tree-drop-dir={root}
      data-drop-target={isRootDropTarget || undefined}
      // The strip under the last row is the root's own: it takes a drop meant
      // for the workspace folder and the right-click that offers a new note.
      className={`pb-6 rounded-[var(--glyph-radius-sm)] ${
        isRootDropTarget ? "bg-[var(--glyph-hover)]" : ""
      }`}
      onContextMenu={handleRootContextMenu}
      onKeyDown={handleKeyDown}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      <ul className="space-y-0.5">
        {entries.map((entry) => (
          <FileTreeEntry key={entry.path} {...childProps} entry={entry} depth={0} />
        ))}
      </ul>
      <ContextMenu menu={menu} onClose={closeMenu} />
    </div>
  );
});
