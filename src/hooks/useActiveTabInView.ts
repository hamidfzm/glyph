import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { showActiveTab } from "@/lib/activeTab";

/** Keeps the active tab in sight in a strip that scrolls: when another becomes
 *  active, and when the strip's room or its direction changes. */
export function useActiveTabInView(activeTabId: string | null) {
  const { language } = useTranslation().i18n;

  // biome-ignore lint/correctness/useExhaustiveDependencies: observing anew reports at once, which shows the tab again
  useEffect(() => {
    const column = document.querySelector(".document-column");
    if (!column) return;
    // Not the strip itself: useTitleBarLead resizes it from an observer of this
    // same column, and a second round of reports in one frame is an error.
    const observer = new ResizeObserver(showActiveTab);
    observer.observe(column);
    return () => observer.disconnect();
  }, [activeTabId, language]);
}
