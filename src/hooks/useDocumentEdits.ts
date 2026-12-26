import { invoke } from "@tauri-apps/api/core";
import { type RefObject, useCallback, useRef } from "react";
import type { EnqueueWrite } from "@/hooks/useWriteQueue";
import { emptyHistory, popRedo, popUndo, pushEntry, type TabHistory } from "@/lib/editHistory";
import {
  type FencedBlock,
  replaceFencedBlockBody,
  replaceSourceDocument,
} from "@/lib/fencedBlockEdit";
import { EDITOR_MODE } from "@/lib/settings";
import { isFencedDocument } from "@/lib/sourceDocuments";
import {
  activeFileOf,
  type FileState,
  liveContentOf,
  type TabsState,
  tabMovedTo,
} from "@/lib/tabs";
import { toggleTaskAtLine } from "@/lib/taskList";

interface UseDocumentEditsOptions {
  stateRef: RefObject<TabsState>;
  updateActiveFile: (id: string, mutator: (f: FileState) => FileState) => void;
  markSelfSave: (path: string) => void;
  enqueueWrite: EnqueueWrite;
}

/**
 * Programmatic (non-typed) document edits (checklist toggles, commits from the
 * canvas and plugin document views, and plugin renderers saving their block) with a per-tab undo/redo stack.
 * The text editor keeps its own history for typed input.
 */
export function useDocumentEdits({
  stateRef,
  updateActiveFile,
  markSelfSave,
  enqueueWrite,
}: UseDocumentEditsOptions) {
  const editHistory = useRef<Map<string, TabHistory>>(new Map());

  /** Drop a tab's undo stack (tab closed, file deleted, or reloaded with different text). */
  const forgetHistory = useCallback((id: string) => {
    editHistory.current.delete(id);
  }, []);

  const findFile = useCallback(
    (id: string) => activeFileOf(stateRef.current.tabs.find((candidate) => candidate.id === id)),
    [stateRef],
  );

  // Write `content` at `path` in its turn, unless the tab left it (that would bring the
  // old file back). Returns the tab's new path if it moved before the write's turn;
  // a rename or move waits for the write itself.
  const writeForTab = useCallback(
    (id: string, path: string, content: string) =>
      enqueueWrite(path, async (): Promise<string | null> => {
        const moved = tabMovedTo(stateRef.current, id, path);
        if (moved) return moved;
        await invoke("write_file", { path, content });
        markSelfSave(path);
        return null;
      }),
    [enqueueWrite, markSelfSave, stateRef],
  );

  const applyToBuffer = useCallback(
    (id: string, next: string) =>
      updateActiveFile(id, (f) => ({
        ...f,
        editContent: next,
        dirty: true,
        revision: f.revision + 1,
      })),
    [updateActiveFile],
  );

  const pushHistory = useCallback((id: string, before: string, after: string) => {
    const current = editHistory.current.get(id) ?? emptyHistory();
    editHistory.current.set(id, pushEntry(current, { before, after }));
  }, []);

  // Apply a programmatic edit. A tab in edit/split mode, or one still holding
  // unsaved edits, takes it in the buffer so the save path writes everything
  // together; only a clean view-mode tab writes straight to disk, following the
  // tab when it is renamed or moved, since no buffer holds the edit.
  const applyProgrammaticEdit = useCallback(
    async (id: string, file: FileState, next: string): Promise<boolean> => {
      if (file.mode !== EDITOR_MODE.view || file.dirty) {
        applyToBuffer(id, next);
        return true;
      }

      const { revision } = file;
      try {
        let target: string | null = file.path;
        while (target !== null) {
          target = await writeForTab(id, target, next);
        }
        updateActiveFile(id, (f) => {
          // Text typed while the write was in flight owns the buffer now.
          if (f.revision !== revision) return { ...f, content: next };
          // A buffer left over from an earlier edit session would shadow the
          // fresh content, since every pane renders the live text.
          return {
            ...f,
            content: next,
            ...(f.editContent != null ? { editContent: next } : {}),
          };
        });
        return true;
      } catch (err) {
        console.error("Failed to apply edit:", err);
        return false;
      }
    },
    [applyToBuffer, updateActiveFile, writeForTab],
  );

  // Apply an edit and push one undo entry for it.
  const recordEdit = useCallback(
    async (id: string, file: FileState, before: string, next: string): Promise<boolean> => {
      const applied = await applyProgrammaticEdit(id, file, next);
      if (applied) pushHistory(id, before, next);
      return applied;
    },
    [applyProgrammaticEdit, pushHistory],
  );

  // Toggle a checklist item by source line number. Pushes the change onto the
  // tab's history stack so it can be undone.
  const toggleTask = useCallback(
    async (id: string, line: number) => {
      const file = findFile(id);
      if (!file) return;
      // The line was reported by a pane rendering the live text.
      const source = liveContentOf(file);
      if (source == null) return;
      const next = toggleTaskAtLine(source, line);
      if (next === source) return;
      await recordEdit(id, file, source, next);
    },
    [findFile, recordEdit],
  );

  // Commit a finished document edit produced by a non-text editor (e.g. the
  // canvas board) and push one undo entry. `next` is the full new content; a
  // no-op (unchanged content) is ignored. It always joins the buffer, in view
  // mode too: a commit can hold text typed just before its editor closed, which
  // a failed direct write would lose. False when the tab is gone.
  const commitEdit = useCallback(
    (id: string, next: string): boolean => {
      const file = findFile(id);
      if (!file) return false;
      /* v8 ignore start -- defensive: every open file has content loaded, so the null fallback is unreachable */
      const before = liveContentOf(file) ?? "";
      /* v8 ignore stop */
      if (next === before) return true;
      applyToBuffer(id, next);
      pushHistory(id, before, next);
      return true;
    },
    [applyToBuffer, findFile, pushHistory],
  );

  // Save a plugin renderer's block of the file at `path`. A source document is
  // that block, so its whole text is replaced. False when the tab shows another
  // file now or its text no longer holds the block as it rendered: replacing
  // it then would clobber newer edits.
  const editFencedBlock = useCallback(
    async (id: string, path: string, block: FencedBlock, code: string): Promise<boolean> => {
      const file = findFile(id);
      if (!file || file.path !== path) return false;
      const source = liveContentOf(file);
      if (source == null) return false;
      const next = isFencedDocument(file.path)
        ? replaceSourceDocument(source, block.code, code)
        : replaceFencedBlockBody(source, block, code);
      if (next === null) return false;
      if (next === source) return true;
      return recordEdit(id, file, source, next);
    },
    [findFile, recordEdit],
  );

  // Step a tab across a history entry. An entry is a whole-document snapshot,
  // so it only applies to the text it was recorded against: if the user has
  // typed since, replaying it would discard that text, so the stack is dropped.
  const replay = useCallback(
    async (id: string, from: string, to: string): Promise<boolean> => {
      const file = findFile(id);
      /* v8 ignore start -- defensive: closing a tab forgets its history, so undo/redo cannot arrive with a stale id */
      if (!file) return false;
      /* v8 ignore stop */
      if (liveContentOf(file) !== from) {
        forgetHistory(id);
        return false;
      }
      return applyProgrammaticEdit(id, file, to);
    },
    [applyProgrammaticEdit, findFile, forgetHistory],
  );

  // An edit recorded while the undo or redo was being written owns the stack now.
  const stepHistory = useCallback((id: string, from: TabHistory, to: TabHistory) => {
    if (editHistory.current.get(id) === from) editHistory.current.set(id, to);
  }, []);

  const undoEdit = useCallback(
    async (id: string) => {
      const history = editHistory.current.get(id);
      if (!history) return;
      const result = popUndo(history);
      if (!result) return;
      const applied = await replay(id, result.entry.after, result.entry.before);
      if (applied) stepHistory(id, history, result.next);
    },
    [replay, stepHistory],
  );

  const redoEdit = useCallback(
    async (id: string) => {
      const history = editHistory.current.get(id);
      if (!history) return;
      const result = popRedo(history);
      if (!result) return;
      const applied = await replay(id, result.entry.before, result.entry.after);
      if (applied) stepHistory(id, history, result.next);
    },
    [replay, stepHistory],
  );

  return { toggleTask, commitEdit, editFencedBlock, undoEdit, redoEdit, forgetHistory };
}
