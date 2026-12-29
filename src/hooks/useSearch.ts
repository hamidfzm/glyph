import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { APP_ONLY_PART } from "@/lib/appOnlyParts";
import { scrollBehavior } from "@/lib/reducedMotion";

interface UseSearchOptions {
  containerRef: RefObject<HTMLDivElement | null>;
}

interface UseSearchReturn {
  query: string;
  setQuery: (q: string) => void;
  matchCount: number;
  currentMatch: number;
  nextMatch: () => void;
  prevMatch: () => void;
  clear: () => void;
}

// React keeps using the text nodes it rendered, so a match leaves the node in place, emptied.
interface SplitText {
  node: Text;
  text: string;
  pieces: ChildNode[];
}

function restoreText(splits: SplitText[]) {
  for (const { node, text, pieces } of splits) {
    for (const piece of pieces) piece.remove();
    // React renders no empty text node here, so any other value is newer text it wrote.
    if (node.nodeValue === "") node.nodeValue = text;
  }
}

function highlightMatches(container: HTMLElement, query: string): SplitText[] {
  if (!query) return [];

  const lowerQuery = query.toLowerCase();
  const splits: SplitText[] = [];

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      // An HTML <mark> inside SVG text would hide the label it splits, so a
      // diagram a plugin draws is left alone, as are its controls, which are no
      // text of the document's. A callout's type name is clipped from sight,
      // so a match in it would be one nobody can see.
      if (
        parent?.closest(
          `mark.search-highlight, script, style, .mermaid-diagram, .markdown-media-print, .markdown-alert-title, [data-render-error], [data-fenced-language] svg, ${APP_ONLY_PART}`,
        )
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const textNodes: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    textNodes.push(node as Text);
    node = walker.nextNode();
  }

  for (const textNode of textNodes) {
    const text = textNode.textContent ?? "";
    const lowerText = text.toLowerCase();
    let idx = lowerText.indexOf(lowerQuery);
    if (idx === -1) continue;

    const pieces: ChildNode[] = [];
    let lastIdx = 0;

    while (idx !== -1) {
      if (idx > lastIdx) {
        pieces.push(document.createTextNode(text.slice(lastIdx, idx)));
      }
      const mark = document.createElement("mark");
      mark.className = "search-highlight";
      mark.textContent = text.slice(idx, idx + query.length);
      pieces.push(mark);
      lastIdx = idx + query.length;
      idx = lowerText.indexOf(lowerQuery, lastIdx);
    }

    if (lastIdx < text.length) {
      pieces.push(document.createTextNode(text.slice(lastIdx)));
    }

    textNode.after(...pieces);
    textNode.nodeValue = "";
    splits.push({ node: textNode, text, pieces });
  }

  return splits;
}

function markActiveMatch(container: HTMLElement, index: number): Element | undefined {
  const marks = container.querySelectorAll("mark.search-highlight");
  for (const mark of marks) {
    mark.classList.remove("search-highlight-active");
  }
  const active = marks[index];
  active?.classList.add("search-highlight-active");
  return active;
}

function setActiveMatch(container: HTMLElement, index: number) {
  const active = markActiveMatch(container, index);
  active?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
}

export function useSearch({ containerRef }: UseSearchOptions): UseSearchReturn {
  const [query, setQueryState] = useState("");
  const [matchCount, setMatchCount] = useState(0);
  const [currentMatch, setCurrentMatch] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const observerRef = useRef<MutationObserver>(undefined);
  const activeQuery = useRef("");
  const splitsRef = useRef<SplitText[]>([]);
  const currentMatchRef = useRef(0);

  useEffect(() => {
    currentMatchRef.current = currentMatch;
  }, [currentMatch]);

  const runHighlight = useCallback(
    (q: string) => {
      const container = containerRef.current;
      if (!container) return;
      // The same query again is a refresh after the DOM changed, which keeps the user's place.
      const isRefresh = q === activeQuery.current;
      const preferredMatch = isRefresh ? currentMatchRef.current : 1;
      activeQuery.current = q;
      restoreText(splitsRef.current);
      splitsRef.current = highlightMatches(container, q);
      // Drop the records of these edits, or the observer would re-highlight for them forever.
      observerRef.current?.takeRecords();
      const count = container.querySelectorAll("mark.search-highlight").length;
      setMatchCount(count);
      if (count > 0) {
        const match = Math.min(Math.max(preferredMatch, 1), count);
        setCurrentMatch(match);
        // Keeping the same match doesn't scroll: the change may be a click elsewhere (a copy icon).
        const keepsPlace = isRefresh && match === preferredMatch;
        if (keepsPlace) markActiveMatch(container, match - 1);
        else setActiveMatch(container, match - 1);
      } else {
        setCurrentMatch(0);
      }
    },
    [containerRef],
  );

  const setQuery = useCallback(
    (q: string) => {
      setQueryState(q);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => runHighlight(q), 150);
    },
    [runHighlight],
  );

  const nextMatch = useCallback(() => {
    const container = containerRef.current;
    if (!container || matchCount === 0) return;
    const next = currentMatch >= matchCount ? 1 : currentMatch + 1;
    setCurrentMatch(next);
    setActiveMatch(container, next - 1);
  }, [containerRef, matchCount, currentMatch]);

  const prevMatch = useCallback(() => {
    const container = containerRef.current;
    if (!container || matchCount === 0) return;
    const prev = currentMatch <= 1 ? matchCount : currentMatch - 1;
    setCurrentMatch(prev);
    setActiveMatch(container, prev - 1);
  }, [containerRef, matchCount, currentMatch]);

  const clear = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    restoreText(splitsRef.current);
    splitsRef.current = [];
    activeQuery.current = "";
    setQueryState("");
    setMatchCount(0);
    setCurrentMatch(0);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  // Re-highlight when the content's DOM changes, not after every render: most change none of it.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let frame = 0;
    const observer = new MutationObserver(() => {
      if (!activeQuery.current) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => runHighlight(activeQuery.current));
    });
    observer.observe(container, { childList: true, characterData: true, subtree: true });
    observerRef.current = observer;
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [containerRef, runHighlight]);

  return { query, setQuery, matchCount, currentMatch, nextMatch, prevMatch, clear };
}
