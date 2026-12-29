import type { TFunction } from "i18next";
import { DeleteIcon } from "@/components/icons/DeleteIcon";
import { DuplicateIcon } from "@/components/icons/DuplicateIcon";
import { FolderIcon } from "@/components/icons/FolderIcon";
import { LinkIcon } from "@/components/icons/LinkIcon";
import { MoveIcon } from "@/components/icons/MoveIcon";
import { NewFolderIcon } from "@/components/icons/NewFolderIcon";
import { NewNoteIcon } from "@/components/icons/NewNoteIcon";
import { NewWindowIcon } from "@/components/icons/NewWindowIcon";
import { PencilIcon } from "@/components/icons/PencilIcon";
import { RevealIcon } from "@/components/icons/RevealIcon";
import type { ContextMenuModel } from "@/components/menu/ContextMenu";
import { PluginIcon } from "@/components/plugins/PluginIcon";
import { type ContextMenuItem, joinGroups } from "@/lib/contextMenuItems";
import type { ContextMenuPoint } from "@/lib/contextMenuPoint";
import { isMobilePlatform } from "@/lib/platform";
import { type CreatableView, newDocumentTitle } from "@/lib/plugins/documentViews";
import type { EntryEditKind } from "./FileTreeEntry";

export interface FileTreeMenuTarget extends ContextMenuPoint {
  trigger: HTMLElement;
  label: string;
  dir: string;
  filePath?: string;
  entryPath?: string;
  entryIsDir?: boolean;
}

interface FileTreeMenuActions {
  onOpenFile: (path: string) => void;
  onOpenInNewWindow: (path: string) => void;
  onCreate: (kind: EntryEditKind, dir: string) => void;
  onCreateFromView: (view: CreatableView, dir: string) => void;
  onStartRename: (path: string, isDir: boolean) => void;
  onDuplicate: (path: string) => void;
  onMove: (path: string) => void;
  onCopyPath: (path: string, absolute: boolean) => void;
  onReveal: (path: string) => void;
  onDelete: (path: string) => void;
}

/** Build the workspace-tree context menu for a right-clicked entry, or for the
 *  empty area below the tree (no `entryPath`, so only the create group shows). */
export function buildFileTreeMenu(
  target: FileTreeMenuTarget,
  actions: FileTreeMenuActions,
  views: readonly CreatableView[],
  t: TFunction<"common">,
): ContextMenuModel {
  const { dir, filePath, entryPath, entryIsDir, ...placement } = target;
  const groups: ContextMenuItem[][] = [];

  if (filePath) {
    const open: ContextMenuItem[] = [
      {
        kind: "action",
        label: t("fileTree.open"),
        icon: <FolderIcon />,
        onSelect: () => actions.onOpenFile(filePath),
      },
    ];
    // Desktop only: mobile has no second window to open into.
    if (!isMobilePlatform()) {
      open.push({
        kind: "action",
        label: t("fileTree.openInNewWindow"),
        icon: <NewWindowIcon />,
        onSelect: () => actions.onOpenInNewWindow(filePath),
      });
    }
    groups.push(open);
  }

  groups.push([
    {
      kind: "action",
      label: t("fileTree.newNote"),
      icon: <NewNoteIcon />,
      onSelect: () => actions.onCreate("note", dir),
    },
    ...views.map((view) => ({
      kind: "action" as const,
      label: newDocumentTitle(view),
      icon: view.create.icon && <PluginIcon svg={view.create.icon} />,
      onSelect: () => actions.onCreateFromView(view, dir),
    })),
    {
      kind: "action",
      label: t("fileTree.newFolder"),
      icon: <NewFolderIcon />,
      onSelect: () => actions.onCreate("folder", dir),
    },
  ]);

  if (entryPath) {
    groups.push([
      {
        kind: "action",
        label: t("fileTree.rename"),
        icon: <PencilIcon />,
        onSelect: () => actions.onStartRename(entryPath, !!entryIsDir),
      },
      {
        kind: "action",
        label: t("fileTree.duplicate"),
        icon: <DuplicateIcon />,
        onSelect: () => actions.onDuplicate(entryPath),
      },
      {
        kind: "action",
        label: t("fileTree.move"),
        icon: <MoveIcon />,
        onSelect: () => actions.onMove(entryPath),
      },
    ]);
    groups.push([
      {
        kind: "action",
        label: t("fileTree.copyPath"),
        icon: <LinkIcon />,
        onSelect: () => actions.onCopyPath(entryPath, false),
      },
      {
        kind: "action",
        label: t("fileTree.copyAbsolutePath"),
        icon: <LinkIcon />,
        onSelect: () => actions.onCopyPath(entryPath, true),
      },
      {
        kind: "action",
        label: t("fileTree.reveal"),
        icon: <RevealIcon />,
        onSelect: () => actions.onReveal(entryPath),
      },
    ]);
    groups.push([
      {
        kind: "action",
        label: t("fileTree.delete"),
        icon: <DeleteIcon />,
        danger: true,
        onSelect: () => actions.onDelete(entryPath),
      },
    ]);
  }

  return { ...placement, items: joinGroups(groups) };
}
