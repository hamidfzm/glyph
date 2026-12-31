import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { type Dispatch, type RefObject, type SetStateAction, useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { WorkspaceNotice } from "@/hooks/useWorkspaceNotice";
import { lastSegment, parentDir, pruneInside } from "@/lib/paths";
import { currentPlatform, trashContext } from "@/lib/platform";
import { readWithSettledFileTypes } from "@/lib/plugins/fileTypes";
import type { DirEntry, Workspace } from "@/lib/tabs";

/** What `delete_path` answers: gone, or the Trash refused it and nothing changed. */
type Deleted = { outcome: "gone" } | { outcome: "trashRefused"; reason: string };

/** What to create: a note, a folder, or a file of another type and what it holds. */
export type NewEntry = "note" | "folder" | { extension: string; content: string };

const CREATE_COMMANDS = { note: "create_note", folder: "create_folder" } as const;

interface UseWorkspaceEntriesOptions {
  workspaceRef: RefObject<Workspace | null>;
  setWorkspace: Dispatch<SetStateAction<Workspace | null>>;
  loadDirectory: (path: string) => Promise<DirEntry[]>;
  /** Re-point open tabs (and their watchers) after a rename or move. */
  repointOpenFiles: (oldPath: string, newPath: string) => void;
  onWorkspaceNotice: (notice: WorkspaceNotice) => void;
}

/**
 * Entry mutations on the workspace tree: create, duplicate, delete, and the
 * tree side of a rename or move (`useRelocation` runs the command). Each
 * refreshes the affected directory listings so the change shows immediately
 * rather than waiting on the directory watcher's debounce.
 */
export function useWorkspaceEntries({
  workspaceRef,
  setWorkspace,
  loadDirectory,
  repointOpenFiles,
  onWorkspaceNotice,
}: UseWorkspaceEntriesOptions) {
  const { t } = useTranslation("workspace");

  // Create an entry inside `dir`, then expand `dir` and refresh
  // its listing. Returns the created path, or null.
  const createEntry = useCallback(
    async (dir: string, entry: NewEntry): Promise<string | null> => {
      const ws = workspaceRef.current;
      if (!ws) return null;
      try {
        const target = { dir, root: ws.root };
        const newPath =
          typeof entry === "string"
            ? await invoke<string>(CREATE_COMMANDS[entry], target)
            : await invoke<string>("create_document", { ...target, ...entry });
        const entries = await loadDirectory(dir);
        setWorkspace((prev) => {
          if (!prev) return prev;
          const nodes = new Map(prev.nodes);
          nodes.set(dir, entries);
          const expanded = new Set(prev.expanded);
          if (dir !== prev.root) expanded.add(dir);
          return { ...prev, nodes, expanded };
        });
        return newPath;
      } catch (err) {
        console.error("Failed to create an entry:", err);
        onWorkspaceNotice({ key: "error.couldntCreate", values: { name: lastSegment(dir) } });
        return null;
      }
    },
    [loadDirectory, onWorkspaceNotice, setWorkspace, workspaceRef],
  );

  // Show a finished rename: refresh the parent listing and re-point open tabs.
  const refreshAfterRename = useCallback(
    async (path: string, newPath: string, root: string) => {
      const parent = parentDir(path, root);
      const entries = await loadDirectory(parent);
      repointOpenFiles(path, newPath);
      setWorkspace((prev) => {
        if (prev?.root !== root) return prev;
        const nodes = new Map(prev.nodes);
        nodes.set(parent, entries);
        return { ...prev, nodes };
      });
    },
    [loadDirectory, repointOpenFiles, setWorkspace],
  );

  // Duplicate a note/folder next to itself, then refresh the parent listing.
  const duplicatePath = useCallback(
    async (path: string): Promise<string | null> => {
      const ws = workspaceRef.current;
      if (!ws) return null;
      try {
        const newPath = await invoke<string>("duplicate_path", { path, root: ws.root });
        const parent = parentDir(path, ws.root);
        const entries = await loadDirectory(parent);
        setWorkspace((prev) => {
          if (!prev) return prev;
          const nodes = new Map(prev.nodes);
          nodes.set(parent, entries);
          return { ...prev, nodes };
        });
        return newPath;
      } catch (err) {
        console.error("Failed to duplicate:", err);
        onWorkspaceNotice({ key: "error.couldntDuplicate", values: { name: lastSegment(path) } });
        return null;
      }
    },
    [loadDirectory, onWorkspaceNotice, setWorkspace, workspaceRef],
  );

  // Show a finished move into `toDir`: refresh both listings, prune cached child
  // listings under the old location, and re-point open tabs that moved.
  const refreshAfterMove = useCallback(
    async (from: string, toDir: string, newPath: string, root: string) => {
      const sourceParent = parentDir(from, root);
      const [sourceEntries, destEntries] = await readWithSettledFileTypes(() =>
        Promise.all([loadDirectory(sourceParent), loadDirectory(toDir)]),
      );
      repointOpenFiles(from, newPath);
      setWorkspace((prev) => {
        if (prev?.root !== root) return prev;
        const nodes = new Map(prev.nodes);
        nodes.set(sourceParent, sourceEntries);
        nodes.set(toDir, destEntries);
        pruneInside(nodes.keys(), from, (key) => nodes.delete(key));
        return { ...prev, nodes };
      });
    },
    [loadDirectory, repointOpenFiles, setWorkspace],
  );

  // Delete a note/folder after confirming, then refresh the parent listing and
  // prune cached listings under it. It goes to the system Trash; where the
  // Trash refuses it, erasing is asked about separately. Open tabs are closed
  // by the caller.
  const deleteEntry = useCallback(
    async (path: string): Promise<boolean> => {
      const ws = workspaceRef.current;
      if (!ws) return false;
      const name = lastSegment(path);
      const context = trashContext(currentPlatform());
      const confirmDelete = (key: "message" | "permanentMessage") =>
        ask(t(`confirmDelete.${key}`, { name, context }), {
          title: t("confirmDelete.title"),
          kind: "warning",
        });
      if (!(await confirmDelete("message"))) return false;
      try {
        const deleted = await invoke<Deleted>("delete_path", { path, root: ws.root });
        if (deleted.outcome === "trashRefused") {
          console.error("Failed to move to the Trash:", deleted.reason);
          if (!(await confirmDelete("permanentMessage"))) return false;
          await invoke("delete_path", { path, root: ws.root, permanent: true });
        }
      } catch (err) {
        console.error("Failed to delete:", err);
        onWorkspaceNotice({ key: "error.couldntDelete", values: { name } });
        return false;
      }

      const parent = parentDir(path, ws.root);
      const entries = await loadDirectory(parent);
      setWorkspace((prev) => {
        if (!prev) return prev;
        const nodes = new Map(prev.nodes);
        nodes.set(parent, entries);
        pruneInside(nodes.keys(), path, (key) => nodes.delete(key));
        const expanded = new Set(prev.expanded);
        pruneInside(expanded, path, (key) => expanded.delete(key));
        return { ...prev, nodes, expanded };
      });
      return true;
    },
    [loadDirectory, onWorkspaceNotice, setWorkspace, t, workspaceRef],
  );

  return { createEntry, refreshAfterRename, duplicatePath, refreshAfterMove, deleteEntry };
}
