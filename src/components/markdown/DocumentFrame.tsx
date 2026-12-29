import { type ReactNode, type RefObject, useEffect, useRef } from "react";
import { SearchBar } from "@/components/layout/SearchBar";
import { useSearch } from "@/hooks/useSearch";
import { restoreScroll } from "@/lib/restoreScroll";

export interface DocumentFrameProps {
  initialScrollTop?: number;
  onScrollChange?: (scrollTop: number) => void;
  searchOpen: boolean;
  onSearchClose: () => void;
}

interface Props extends DocumentFrameProps {
  /** The document's body, inside `children`: what find-in-document searches. */
  contentRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

/** The scroller around a rendered document, with its search bar and its remembered scroll position. */
export function DocumentFrame({
  contentRef,
  initialScrollTop = 0,
  onScrollChange,
  searchOpen,
  onSearchClose,
  children,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const search = useSearch({ containerRef: contentRef });

  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-only, restore once when the tab activates
  useEffect(() => {
    const scroller = scrollRef.current;
    const content = contentRef.current;
    if (!scroller || !content || initialScrollTop <= 0) return;
    return restoreScroll(scroller, content, initialScrollTop);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !onScrollChange) return;

    const handler = () => {
      onScrollChange(el.scrollTop);
    };
    el.addEventListener("scroll", handler, { passive: true });
    return () => el.removeEventListener("scroll", handler);
  }, [onScrollChange]);

  const handleSearchClose = () => {
    search.clear();
    onSearchClose();
  };

  return (
    <div className="flex-1 relative min-h-0 min-w-0">
      {searchOpen && (
        <SearchBar
          query={search.query}
          onQueryChange={search.setQuery}
          matchCount={search.matchCount}
          currentMatch={search.currentMatch}
          onNext={search.nextMatch}
          onPrev={search.prevMatch}
          onClose={handleSearchClose}
        />
      )}
      <div
        ref={scrollRef}
        // Split view resolves this scroller by attribute, as it does the
        // editor's `.cm-scroller`, so neither pane needs a ref prop. It is
        // also how `documentBody()` tells the document from other markdown.
        data-scroll-container=""
        // The gutter stays for a document too short to scroll, so its text sits
        // where the editor puts it (editorTheme.ts).
        className="absolute inset-0 overflow-y-auto [scrollbar-gutter:stable]"
        // Keep anchor targets a few pixels off the top edge when scrolled to
        // via TOC / `#anchor`. Extra scroll room past the last heading lives
        // on `.markdown-body` as `padding-bottom` so end-of-document targets
        // can still scroll to the top of the viewport.
        style={{ scrollPaddingTop: "16px" }}
      >
        {children}
      </div>
    </div>
  );
}
