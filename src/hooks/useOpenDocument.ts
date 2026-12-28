import { invoke } from "@tauri-apps/api/core";
import { type RefObject, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { SetTabsState } from "@/hooks/useTabStrip";
import type { WorkspaceNotice } from "@/hooks/useWorkspaceNotice";
import { isCanvasFile } from "@/lib/canvasExtensions";
import { isCliExportProcess } from "@/lib/cliExport";
import { D2_EXTENSIONS } from "@/lib/d2Extensions";
import { loadFileContent } from "@/lib/documentContent";
import { documentPath } from "@/lib/documentPath";
import { shownInAnotherWindow } from "@/lib/documentWindow";
import { isImageFile } from "@/lib/imageExtensions";
import { MARKDOWN_EXTENSIONS } from "@/lib/markdownExtensions";
import { isSupportedFile } from "@/lib/notebookExtensions";
import { displayName, isPathInside } from "@/lib/paths";
import { pickFiles } from "@/lib/pickers";
import { isMobilePlatform } from "@/lib/platform";
import { contributionTitle } from "@/lib/plugins/contributionKey";
import { documentViews } from "@/lib/plugins/documentViews";
import { DELEGATED_EXTENSIONS, registeredExtensions } from "@/lib/plugins/fileTypes";
import { EDITOR_MODE, type EditorMode } from "@/lib/settings";
import { isSourceDocument } from "@/lib/sourceDocuments";
import { generateTabId, nextUntitledTitle } from "@/lib/tabIds";
import {
  type FileTab,
  makeFileState,
  type PluginTab,
  type TabsState,
  type Workspace,
} from "@/lib/tabs";
import { setWorkspaceLastFile } from "@/lib/workspace";

/** Per-call options for `openFile`. */
export interface OpenFileOptions {
  /**
   * The open was not a direct request for this note (a workspace auto-loading
   * its remembered file, navigation history replaying an entry, session
   * restore). A note living in another window is then reported rather than
   * raising that window, and a file that does not open is not announced.
   */
  implicit?: boolean;
  /**
   * Birth the tab already scrolled to this position (the viewer only reads
   * the position once, on mount). Session restore.
   */
  initialScrollTop?: number;
  /**
   * Lets a restore abandoned mid-flight drop the tab instead of adding it to
   * whatever workspace replaced it.
   */
  stillWanted?: () => boolean;
  /**
   * Keeps a restored tab out of Recent Files and the workspace's remembered
   * last file.
   */
  silent?: boolean;
}

interface UseOpenDocumentOptions {
  stateRef: RefObject<TabsState>;
  setState: SetTabsState;
  workspaceRef: RefObject<Workspace | null>;
  /** `prev` with `id` active, the outgoing tab's scroll snapshotted. */
  withActiveTab: (prev: TabsState, id: string) => TabsState;
  addToRecent: (path: string) => void;
  getDefaultEditorMode: () => EditorMode;
  onWorkspaceNotice: (notice: WorkspaceNotice) => void;
}

/** Everything that puts a new tab on the strip: files, blank buffers, plugin tab views. */
export function useOpenDocument({
  stateRef,
  setState,
  workspaceRef,
  withActiveTab,
  addToRecent,
  getDefaultEditorMode,
  onWorkspaceNotice,
}: UseOpenDocumentOptions) {
  const { t } = useTranslation("workspace");
  const onWorkspaceNoticeRef = useRef(onWorkspaceNotice);
  onWorkspaceNoticeRef.current = onWorkspaceNotice;

  // Open a file as a document tab; if it's already open, activate its tab.
  // Resolves to the tab's id when this window ends up showing the file, or
  // undefined when nothing opened, so an implicit caller can tell "opened"
  // from "lives in another window".
  const openFile = useCallback(
    async (requested: string, options?: OpenFileOptions): Promise<string | undefined> => {
      // Defensive gate: never load an unsupported file. Glyph rendering treats
      // content as markdown (HTML included via the sanitizer), so opening a
      // random `.txt` / `.html` / etc. is a code-injection vector.
      // Images/SVGs are allowed: they render in the read-only image viewer,
      // never as text. Source documents (`.d2`, `.ipynb`, and extensions an
      // enabled plugin registered) are allowed because they render fenced as
      // code or in their plugin's view, never as markdown.
      // Android's document picker returns opaque `content://` URIs with no file
      // extension, so the extension-based check below can't classify them. The
      // picker's own type filters already restricted selection to supported
      // files, so trust them here. (iOS returns `file://` URLs that keep the
      // extension and take the normal path.)
      // A restore or a history step that finds its note gone moves on; someone
      // who asked for this file (a recent one, say) is told it did not open.
      const reportFailure = () => {
        if (options?.implicit) return;
        onWorkspaceNoticeRef.current({
          key: "error.couldntOpenFile",
          values: { name: displayName(requested) },
        });
      };
      const isAndroidContentUri = requested.startsWith("content://");
      if (!isAndroidContentUri && !isSupportedFile(requested) && !isImageFile(requested)) {
        console.warn(`Refusing to open unsupported file: ${requested}`);
        reportFailure();
        return undefined;
      }
      const tabOn = (path: string) =>
        stateRef.current.tabs.find((tab) => tab.kind === "file" && tab.file.path === path);
      // Every guard below compares paths as strings, so the file takes its one
      // spelling first: a second tab on it would break INV-1 and INV-3. A tab's
      // own path already is that spelling, and a search hit jumps within it
      // straight after this call, so that open activates in this tick.
      const path = tabOn(requested) ? requested : await documentPath(requested);
      const existing = tabOn(path);
      if (existing) {
        setState((prev) => withActiveTab(prev, existing.id));
        return existing.id;
      }
      // A note lives in one window. If another window already shows it, do not
      // load a second buffer over the same file: two edit buffers and two
      // autosave chains on one path means the later write silently discards the
      // other window's edits (INV-1, INV-3).
      //
      // An explicit open raises the window holding it, which is what the user
      // asked for. An implicit one (a workspace auto-loading its remembered
      // file, history replaying a move) reports the miss instead: yanking focus
      // to another window on a gesture the user did not make for that note is
      // worse than showing nothing.
      if (await shownInAnotherWindow(path, { focus: !options?.implicit })) return undefined;

      const id = generateTabId();
      try {
        // Images are binary: never read them as text. The viewer renders from
        // the asset protocol, whose URL is static, so a watch would refresh
        // nothing. Mobile picker URIs are out of reach of the Rust commands
        // (see loadFileContent), the check and the watch below included.
        const isImage = isImageFile(path);
        let content: string | null = null;
        if (isImage) {
          // With no text to read, this is what refuses a missing or ungranted image.
          if (!isMobilePlatform()) await invoke("check_path_exists", { path });
        } else {
          content = await loadFileContent(path);
          if (!isMobilePlatform()) await invoke("watch_file", { path });
        }
        // The caller lost interest while the content loaded (the workspace
        // being restored was replaced): drop the tab and its fresh watch
        // (unwatching a never-watched image is a harmless backend no-op). If
        // the successor already opened the same path, the watch is now that
        // tab's; the registry is not refcounted, so removing it would kill
        // the live tab's auto-reload.
        if (options?.stillWanted && !options.stillWanted()) {
          if (!tabOn(path)) invoke("unwatch_file", { path }).catch(() => {});
          return;
        }
        // Canvases, images, and source documents open straight into
        // the viewer regardless of the user's default editor mode. So does a
        // headless export: it snapshots the viewer, which edit mode never mounts.
        const opensInViewer =
          isImage || isCanvasFile(path) || isSourceDocument(path) || isCliExportProcess();
        const mode = opensInViewer ? EDITOR_MODE.view : getDefaultEditorMode();
        const newTab: FileTab = {
          id,
          kind: "file",
          file: {
            ...makeFileState(path, mode),
            content,
            scrollTop: options?.initialScrollTop ?? 0,
          },
        };
        // Another open, or a Save As, can have put a tab on this path during the load.
        const landed = tabOn(path);
        if (landed) setState((prev) => withActiveTab(prev, landed.id));
        else setState((prev) => withActiveTab({ ...prev, tabs: [...prev.tabs, newTab] }, id));
        if (!options?.silent) {
          addToRecent(path);
          // Remember workspace notes in `.glyph/state.json` (git-ignored) so
          // the workspace re-opens onto them next time. Fire-and-forget: a
          // failure here is never fatal to opening the file.
          const root = workspaceRef.current?.root;
          if (root && isPathInside(path, root)) {
            setWorkspaceLastFile(root, path).catch(() => {});
          }
        }
        return landed?.id ?? id;
      } catch (err) {
        console.error("Failed to open file:", err);
        reportFailure();
      }
      return undefined;
    },
    [addToRecent, getDefaultEditorMode, setState, stateRef, withActiveTab, workspaceRef],
  );

  // Open a fresh in-memory buffer (Untitled-N) in edit mode.
  const newDocument = useCallback(() => {
    const id = generateTabId();
    const title = nextUntitledTitle();
    const newTab: FileTab = {
      id,
      kind: "file",
      file: {
        ...makeFileState(title, EDITOR_MODE.edit),
        content: "",
        editContent: "",
        virtual: true,
      },
    };
    setState((prev) => withActiveTab({ ...prev, tabs: [...prev.tabs, newTab] }, id));
  }, [setState, withActiveTab]);

  // Open (or re-activate) the tab of a plugin's tab view, one per view. The
  // optional root must match the open workspace (session restore and history
  // pass the one they recorded); without a workspace the call is a no-op.
  const openPluginTab = useCallback(
    (view: string, root?: string) => {
      const wsRoot = workspaceRef.current?.root;
      if (!wsRoot || (root !== undefined && root !== wsRoot)) return;
      const id = generateTabId();
      setState((prev) => {
        const existing = prev.tabs.find((tab) => tab.kind === "plugin" && tab.view === view);
        if (existing) return withActiveTab(prev, existing.id);
        const newTab: PluginTab = { id, kind: "plugin", view, root: wsRoot, file: null };
        return withActiveTab({ ...prev, tabs: [...prev.tabs, newTab] }, id);
      });
    },
    [setState, withActiveTab, workspaceRef],
  );

  const openFileDialog = useCallback(async () => {
    // Plugin file types have no picker entry of their own, unlike document
    // views; the all-documents filter is where they become reachable. It keeps
    // the delegated types, which open as source while their plugin is off.
    const pluginExtensions = registeredExtensions();
    const selected = await pickFiles([
      {
        name: t("common:fileDialog.documents"),
        extensions: [
          ...new Set([...MARKDOWN_EXTENSIONS, ...DELEGATED_EXTENSIONS, ...pluginExtensions]),
        ],
      },
      {
        name: t("common:fileDialog.markdown"),
        extensions: MARKDOWN_EXTENSIONS as string[],
      },
      ...documentViews.list().map((view) => ({
        name: contributionTitle(view),
        extensions: [...view.extensions],
      })),
      {
        name: t("common:fileDialog.d2"),
        extensions: D2_EXTENSIONS as string[],
      },
    ]);
    if (selected) {
      for (const path of selected) {
        await openFile(path);
      }
    }
  }, [openFile, t]);

  return { openFile, newDocument, openPluginTab, openFileDialog };
}
