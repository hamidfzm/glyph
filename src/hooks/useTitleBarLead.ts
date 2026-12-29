import { type RefObject, useLayoutEffect, useRef } from "react";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { showActiveTab } from "@/lib/activeTab";
import { isRtl } from "@/lib/locales";

/** Keeps the title bar's leading part as wide as the columns before the
 *  document, also while a sidebar is dragged, so the tabs start over it. */
export function useTitleBarLead(isInset: boolean): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const { sidebarLayout, swapSidebarSides } = useSidebarLayoutContext();

  // biome-ignore lint/correctness/useExhaustiveDependencies: each moves the document's column, or this element, without resizing the column
  useLayoutEffect(() => {
    const lead = ref.current;
    const column = document.querySelector(".document-column");
    if (!lead || !column) return;
    const align = () => {
      const from = lead.getBoundingClientRect();
      const to = column.getBoundingClientRect();
      const width = isRtl() ? from.right - to.right : to.left - from.left;
      lead.style.width = `${Math.max(0, width)}px`;
      // The strip after it has other room now.
      showActiveTab();
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(column);
    // A change of direction moves the column without resizing it.
    const direction = new MutationObserver(align);
    direction.observe(document.documentElement, { attributeFilter: ["dir"] });
    return () => {
      observer.disconnect();
      direction.disconnect();
    };
  }, [sidebarLayout, swapSidebarSides, isInset]);

  return ref;
}
