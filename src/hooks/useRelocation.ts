import { invoke } from "@tauri-apps/api/core";
import { type RefObject, useCallback } from "react";
import type { WorkspaceNotice } from "@/hooks/useWorkspaceNotice";
import type { EnqueueRelocation } from "@/hooks/useWriteQueue";
import { basename, lastSegment, relativeToRoot } from "@/lib/paths";
import { type FileTab, fileTabs, type TabsState, type Workspace } from "@/lib/tabs";
import { unlistedStranded } from "@/lib/unlistedStranded";
import type { Relink, RelinkedFile, RelinkRequest } from "@/lib/vault";

interface UseRelocationOptions {
  stateRef: RefObject<TabsState>;
  workspaceRef: RefObject<Workspace | null>;
  saveUntilClean: (dirtyTabs: () => FileTab[]) => Promise<FileTab[]>;
  enqueueRelocation: EnqueueRelocation;
  markSelfSave: (path: string) => void;
  reloadFromDisk: (tabId: string, path: string, revision?: number) => Promise<void>;
  refreshIndexes: (root: string, isCurrent: () => boolean) => Promise<void>;
  refreshAfterRename: (path: string, newPath: string, root: string) => Promise<void>;
  refreshAfterMove: (from: string, toDir: string, newPath: string, root: string) => Promise<void>;
  confirmRelink: (request: RelinkRequest) => Promise<boolean>;
  onWorkspaceNotice: (notice: WorkspaceNotice, options?: { persistent?: boolean }) => void;
}

const FAILED_KEYS = {
  rename_path: "error.couldntRename",
  move_path: "error.couldntMove",
} as const;

interface Relocated {
  done: Relink;
  /** The revision of each tab as the move began. */
  revisions: Map<string, number>;
  /** Files with broken links the prompt did not list. */
  unlisted: RelinkedFile[];
}

/**
 * Rename and move with their link rewrite. The backend previews the files it
 * would change and those whose links it would break; the user confirms, the
 * tabs it would change are saved so the rewrite reads their edits, and once it
 * lands the rewritten tabs reload and the index catches up.
 */
export function useRelocation({
  stateRef,
  workspaceRef,
  saveUntilClean,
  enqueueRelocation,
  markSelfSave,
  reloadFromDisk,
  refreshIndexes,
  refreshAfterRename,
  refreshAfterMove,
  confirmRelink,
  onWorkspaceNotice,
}: UseRelocationOptions) {
  const confirm = useCallback(
    async (preview: Relink, root: string): Promise<boolean> => {
      const { files, stranded } = preview;
      if (files.length === 0 && stranded.length === 0) return true;
      const affected = new Set(files.map((file) => file.path));
      const dirtyTabs = () =>
        fileTabs(stateRef.current).filter((tab) => tab.file.dirty && affected.has(tab.file.path));
      const unsaved = dirtyTabs().map((tab) => tab.file.path);
      if (!(await confirmRelink({ root, files, stranded, unsaved }))) return false;
      // The prompt is open for an unbounded time, so save what is dirty now.
      const failed = await saveUntilClean(dirtyTabs);
      return failed.length === 0;
    },
    [confirmRelink, saveUntilClean, stateRef],
  );

  // Null when the user backs out at the prompt, or the workspace changed before
  // the move's turn came. The move and `follow` (the tabs taking the new path) run in
  // `from`'s turn in the write queue; `confirm`'s saves stay outside, as they would wait on it.
  const relocate = useCallback(
    async (
      command: "rename_path" | "move_path",
      args: Record<string, unknown>,
      root: string,
      from: string,
      follow: (done: Relink) => Promise<void>,
    ) => {
      // Only the command's own failure means nothing moved; a later step can fail after it did.
      const run = (dryRun: boolean) =>
        invoke<Relink>(command, { ...args, root, dryRun }).catch((err) => {
          onWorkspaceNotice({ key: FAILED_KEYS[command], values: { name: lastSegment(from) } });
          throw err;
        });
      const preview = await run(true);
      if (!(await confirm(preview, root))) return null;
      return enqueueRelocation(from, async () => {
        if (workspaceRef.current?.root !== root) return null;
        const revisions = new Map(
          fileTabs(stateRef.current).map((tab) => [tab.id, tab.file.revision] as const),
        );
        const done = await run(false);
        await follow(done);
        return { done, revisions, unlisted: unlistedStranded(preview, done, from) };
      });
    },
    [confirm, enqueueRelocation, onWorkspaceNotice, stateRef, workspaceRef],
  );

  const settle = useCallback(
    async ({ done, revisions, unlisted }: Relocated, root: string) => {
      // Marked before the reloads below start, or each would read twice, overtaken by its own mark.
      for (const file of done.files) markSelfSave(file.path);
      if (done.failed) {
        console.error("Failed to update links:", done.failed.error);
        onWorkspaceNotice(
          { key: "notice.relinkFailed", values: { name: basename(done.failed.path) } },
          { persistent: true },
        );
      } else if (unlisted.length > 0) {
        onWorkspaceNotice(
          {
            key: "notice.relinkStranded",
            values: { files: unlisted.map((file) => relativeToRoot(file.path, root)).join(", ") },
          },
          { persistent: true },
        );
      }
      const rewritten = new Set(done.files.map((file) => file.path));
      // A tab edited while the move ran keeps what was typed.
      const reloads = fileTabs(stateRef.current)
        .filter((tab) => rewritten.has(tab.file.path))
        .map((tab) => reloadFromDisk(tab.id, tab.file.path, revisions.get(tab.id)));
      const isCurrent = () => workspaceRef.current?.root === root;
      await Promise.all([...reloads, refreshIndexes(root, isCurrent)]);
    },
    [markSelfSave, onWorkspaceNotice, refreshIndexes, reloadFromDisk, stateRef, workspaceRef],
  );

  // `extensions`: the plugin file types the new name may end in.
  const renamePath = useCallback(
    async (path: string, newName: string, extensions: string[] = []): Promise<string | null> => {
      const root = workspaceRef.current?.root;
      if (!root) return null;
      try {
        const relocated = await relocate(
          "rename_path",
          { path, newName, extensions },
          root,
          path,
          (done) => refreshAfterRename(path, done.newPath, root),
        );
        if (!relocated) return null;
        await settle(relocated, root);
        return relocated.done.newPath;
      } catch (err) {
        console.error("Failed to rename:", err);
        return null;
      }
    },
    [refreshAfterRename, relocate, settle, workspaceRef],
  );

  const movePath = useCallback(
    async (from: string, toDir: string): Promise<string | null> => {
      const root = workspaceRef.current?.root;
      if (!root) return null;
      try {
        const relocated = await relocate("move_path", { from, toDir }, root, from, async (done) => {
          if (done.newPath !== from) await refreshAfterMove(from, toDir, done.newPath, root);
        });
        if (!relocated) return null;
        const { newPath } = relocated.done;
        if (newPath === from) return from;
        await settle(relocated, root);
        return newPath;
      } catch (err) {
        console.error("Failed to move:", err);
        return null;
      }
    },
    [refreshAfterMove, relocate, settle, workspaceRef],
  );

  return { renamePath, movePath };
}
