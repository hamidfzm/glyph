import { useCallback, useEffect, useRef, useState } from "react";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useTabsContext } from "@/contexts/TabsContext";
import { isAppCovered } from "@/lib/appCover";
import { locateLineInDocument, locateWhenRendered } from "@/lib/documentHighlight";
import { moveFocus } from "@/lib/takeFocus";
import {
  DEFAULT_SEARCH_OPTIONS,
  EMPTY_SEARCH_RESULTS,
  type SearchMatch,
  type SearchOptions,
  type SearchResults,
  searchWorkspace,
} from "@/lib/workspaceSearch";

// Long enough that typing a word doesn't walk the vault once per keystroke.
const DEBOUNCE_MS = 200;

export interface WorkspaceSearchController {
  open: boolean;
  query: string;
  options: SearchOptions;
  results: SearchResults;
  /** Set while a scan is in flight, including during the debounce. */
  searching: boolean;
  /** True when the last scan was rejected, in practice a bad regex. */
  failed: boolean;
  /** Set by `openPanel` until the query field has taken the focus. */
  focusWanted: boolean;
  onFocused: () => void;
  setQuery: (next: string) => void;
  toggleOption: (key: keyof SearchOptions) => void;
  openPanel: () => void;
  closePanel: () => void;
  /** Opens the file at `path` and scrolls to the match. */
  openMatch: (path: string, match: SearchMatch) => void;
}

/**
 * Owns the vault-wide search in the files sidebar: its open state, query,
 * toggles, and the debounced `search_workspace` round-trip. The scan runs on
 * demand rather than against a kept index, so results are current by
 * construction and the file watcher has nothing to invalidate.
 */
export function useWorkspaceSearch(): WorkspaceSearchController {
  const { workspace, openFile, showWorkspaceNotice } = useTabsContext();
  const { filesVisible, toggleFiles } = useSidebarLayoutContext();
  const root = workspace?.root ?? null;
  // Kept as the root it was opened on, so changing the folder closes it.
  const [openRoot, setOpenRoot] = useState<string | null>(null);
  const open = root !== null && openRoot === root;
  // Forgotten rather than remembered, or coming back to it would reopen it.
  if (openRoot !== null && !open) setOpenRoot(null);
  const [focusWanted, setFocusWanted] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<SearchOptions>(DEFAULT_SEARCH_OPTIONS);
  const [results, setResults] = useState<SearchResults>(EMPTY_SEARCH_RESULTS);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  // Monotonic request id: a slow scan that resolves after a newer one started
  // must not overwrite the newer results.
  const requestRef = useRef(0);
  const cancelLocateRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    // First, so closing or changing the folder also drops a scan under way.
    requestRef.current += 1;
    const request = requestRef.current;
    if (!open || !root || query.length === 0) {
      setResults(EMPTY_SEARCH_RESULTS);
      setFailed(false);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      searchWorkspace(root, query, options)
        .then((next) => {
          if (requestRef.current !== request) return;
          setResults(next);
          setFailed(false);
        })
        .catch(() => {
          if (requestRef.current !== request) return;
          setResults(EMPTY_SEARCH_RESULTS);
          setFailed(true);
        })
        .finally(() => {
          if (requestRef.current === request) setSearching(false);
        });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [open, query, options, root]);

  // A pending jump outlives a closed panel on purpose (the reader may close it
  // right after clicking a hit, and a phone's drawer closes by itself); only
  // unmounting the app abandons it.
  useEffect(() => () => cancelLocateRef.current?.(), []);

  // The menu item and palette entry are already workspace-gated; the raw
  // keyboard shortcut is not, so the guard here keeps all three consistent.
  const openPanel = useCallback(() => {
    if (!root || isAppCovered()) return;
    // A name being typed in the tree is saved on blur, and the tree goes away.
    (document.activeElement as HTMLElement | null)?.blur();
    // The field may still be loading, and keys go to a caret left in the editor.
    moveFocus(null);
    if (!filesVisible) toggleFiles();
    setOpenRoot(root);
    setFocusWanted(true);
  }, [root, filesVisible, toggleFiles]);
  const onFocused = useCallback(() => setFocusWanted(false), []);
  const closePanel = useCallback(() => setOpenRoot(null), []);
  const toggleOption = useCallback((key: keyof SearchOptions) => {
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const openMatch = useCallback(
    (path: string, match: SearchMatch) => {
      cancelLocateRef.current?.();
      const cancelLocate = locateWhenRendered(
        () => locateLineInDocument(match.line, match.text),
        // A notice rather than a note in the panel, which a phone's drawer hides.
        () => showWorkspaceNotice({ key: "error.couldntShowMatch" }),
      );
      cancelLocateRef.current = cancelLocate;
      // Nothing opened here, so there is no line to look for.
      void openFile(path).then((opened) => {
        if (opened === undefined) cancelLocate();
      });
    },
    [openFile, showWorkspaceNotice],
  );

  return {
    open,
    query,
    options,
    results,
    searching,
    failed,
    focusWanted,
    onFocused,
    setQuery,
    toggleOption,
    openPanel,
    closePanel,
    openMatch,
  };
}
