import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import type { WorkspaceSearchController } from "@/hooks/useWorkspaceSearch";
import { isAppCovered } from "@/lib/appCover";
import { hasOpenDialog } from "@/lib/openModal";
import { lastSegment, parentDir, relativeToRoot } from "@/lib/paths";
import type { SearchMatch } from "@/lib/workspaceSearch";
import { FileIcon } from "./FileIcon";
import { PanelHeader } from "./PanelHeader";
import { SearchResultRow } from "./SearchResultRow";
import { SearchToggle } from "./SearchToggle";
import { ToolbarButton } from "./ToolbarButton";

interface WorkspaceSearchProps {
  workspaceRoot: string;
  search: WorkspaceSearchController;
  onClose: () => void;
}

/** The view that takes the file tree's place to search every note in the
 *  workspace: the query and its options, then the hits grouped by file. */
export function WorkspaceSearch({ workspaceRoot, search, onClose }: WorkspaceSearchProps) {
  const { t } = useTranslation("common");
  const { compact, closeCompactPanels } = useSidebarLayoutContext();
  const { query, options, results, focusWanted, onFocused, toggleOption } = search;
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // The bar covers the top of the list, by more the longer its notes are, so a
  // row scrolls clear of its real height. Every render: a selection is one, and
  // this runs before the row scrolls.
  useLayoutEffect(() => {
    rootRef.current?.style.setProperty("--search-bar-height", `${barRef.current?.offsetHeight}px`);
  });

  // Flat view of the grouped results, in render order, for arrow-key stepping.
  const hits = useMemo(
    () =>
      results.files.flatMap((file) => file.matches.map((match) => ({ path: file.path, match }))),
    [results],
  );

  // Only when asked for: the view also comes back with a sidebar that was
  // hidden and shown again, and must not pull the focus out of the editor.
  useEffect(() => {
    if (!focusWanted) return;
    onFocused();
    // A prompt can open while this view's code is still loading.
    if (isAppCovered()) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusWanted, onFocused]);

  // Reset selection when the result set changes so the top hit is primed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when results change
  useEffect(() => {
    setSelectedIndex(0);
  }, [results]);

  // The view stays open so one query can answer several "where else" clicks.
  // On a phone the sidebar is a drawer over the document, so it gives way.
  const handleOpenMatch = (path: string, match: SearchMatch) => {
    search.openMatch(path, match);
    if (compact) closeCompactPanels();
    else inputRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    // The focus can stray back here from under a dialog, whose keys are its own.
    if (isAppCovered()) return;
    if (event.key === "Escape") {
      // A link preview closes first, and a repeat is the press that closed a dialog.
      if (event.repeat || hasOpenDialog()) return;
      event.preventDefault();
      onClose();
      return;
    }
    // The options are buttons of their own, so Enter on one presses it.
    if (event.target !== inputRef.current) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((prev) => Math.min(prev + 1, hits.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      // While a scan runs the hits are the last query's, and are not shown. A
      // repeat is the press that opened the search.
      const hit = search.searching || event.repeat ? undefined : hits[selectedIndex];
      if (hit) handleOpenMatch(hit.path, hit.match);
    }
  };

  const renderBody = () => {
    const note = (message: string) => <p className="workspace-search-note">{message}</p>;
    if (search.failed) {
      return note(t(options.regex ? "workspaceSearch.invalidPattern" : "workspaceSearch.failed"));
    }
    if (query.length === 0) return note(t("workspaceSearch.prompt"));
    if (search.searching) return note(t("workspaceSearch.searching"));
    if (results.total === 0) return note(t("workspaceSearch.noResults"));

    // Rows are grouped by file but selected by flat index, so each file block
    // starts at the running count of the rows above it.
    let flatIndex = 0;
    return results.files.map((file) => {
      const start = flatIndex;
      flatIndex += file.matches.length;
      const relative = relativeToRoot(file.path, workspaceRoot);
      return (
        <section key={file.path}>
          <h4 className="workspace-search-file" title={file.path}>
            <FileIcon path={file.path} />
            <span className="workspace-search-name" dir="auto">
              {lastSegment(relative)}
            </span>
            <span className="workspace-search-folder" dir="auto">
              {parentDir(relative, "")}
            </span>
            <span className="workspace-search-count">{file.matches.length}</span>
          </h4>
          {file.matches.map((match, i) => {
            const index = start + i;
            return (
              <SearchResultRow
                key={`${match.line}:${match.column}`}
                match={match}
                selected={selectedIndex === index}
                onOpen={() => handleOpenMatch(file.path, match)}
                onHover={() => setSelectedIndex(index)}
              />
            );
          })}
        </section>
      );
    });
  };

  return (
    <search ref={rootRef} className="workspace-search" onKeyDown={handleKeyDown}>
      <PanelHeader
        label={t("workspaceSearch.title")}
        actions={
          <ToolbarButton title={t("search.close")} onClick={onClose}>
            <CloseIcon size={14} />
          </ToolbarButton>
        }
      />
      <div ref={barRef} className="workspace-search-bar">
        <div className="workspace-search-field">
          <input
            ref={inputRef}
            type="text"
            className="workspace-search-input"
            placeholder={t("workspaceSearch.placeholder")}
            value={query}
            onChange={(e) => search.setQuery(e.target.value)}
            aria-label={t("workspaceSearch.queryLabel")}
          />
          <SearchToggle
            glyph="Aa"
            label={t("workspaceSearch.caseSensitive")}
            active={options.caseSensitive}
            onToggle={() => toggleOption("caseSensitive")}
          />
          <SearchToggle
            glyph="ab"
            label={t("workspaceSearch.wholeWord")}
            active={options.wholeWord}
            onToggle={() => toggleOption("wholeWord")}
          />
          <SearchToggle
            glyph=".*"
            label={t("workspaceSearch.regex")}
            active={options.regex}
            onToggle={() => toggleOption("regex")}
          />
        </div>
        {/* Up here because the end of a capped list is hundreds of rows away. */}
        {results.truncated && (
          <p className="workspace-search-note">{t("workspaceSearch.truncated")}</p>
        )}
        {results.oversized > 0 && (
          <p className="workspace-search-note">
            {t("workspaceSearch.oversized", { count: results.oversized })}
          </p>
        )}
      </div>
      {renderBody()}
    </search>
  );
}
