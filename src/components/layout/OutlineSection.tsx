import { useCallback } from "react";
import { ROW_CLASS, SELECTED_ROW_CLASS } from "@/components/layout/sidebarRowStyles";
import { ContextMenu } from "@/components/menu/ContextMenu";
import { useOutlineContextMenu } from "@/hooks/useOutlineContextMenu";
import type { TocEntry } from "@/hooks/useTableOfContents";
import { scrollToHeading } from "@/lib/scrollToHeading";

// The document outline: a flat, indented list of headings that scrolls the
// active one into view and highlights whichever heading is currently active.
export function OutlineSection({ entries, activeId }: { entries: TocEntry[]; activeId: string }) {
  const scrollTo = useCallback((id: string) => {
    scrollToHeading(id);
  }, []);
  const { menu, openAt, close: closeMenu } = useOutlineContextMenu(entries);

  if (entries.length === 0) return null;

  return (
    <>
      <ul className="space-y-0.5">
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              onClick={() => scrollTo(entry.id)}
              onContextMenu={(e) => openAt(e, entry)}
              className={`outline-item flex w-full text-start text-[length:var(--glyph-text-md)] leading-[19px] py-2 px-2 rounded-[7px] transition-colors ${
                activeId === entry.id ? SELECTED_ROW_CLASS : ROW_CLASS
              }`}
              style={{ paddingInlineStart: `${(entry.level - 1) * 12 + 8}px` }}
              title={entry.text}
            >
              <span className="truncate" dir="auto">
                {entry.text}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <ContextMenu menu={menu} onClose={closeMenu} />
    </>
  );
}
