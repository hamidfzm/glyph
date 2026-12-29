import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { PluginStatusBarItems } from "@/components/plugins/PluginStatusBarItems";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useTabsContext } from "@/contexts/TabsContext";
import { useNoteZoomMap } from "@/contexts/ZoomContext";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { useSettings } from "@/hooks/useSettings";
import { fileTypeLabel } from "@/lib/fileTypeLabel";
import { countWords, readingMinutes } from "@/lib/markdown";
import { documentViewFor, documentViews } from "@/lib/plugins/documentViews";
import { ZOOM_DEFAULT } from "@/lib/settingsDisplay";
import { SyncStatusIndicator } from "./SyncStatusIndicator";

interface StatusBarProps {
  // `null` when the cloud-sync feature flag is off, in which case the sync
  // status is hidden entirely.
  onOpenSync: (() => void) | null;
}

export function StatusBar({ onOpenSync }: StatusBarProps) {
  const { t } = useTranslation("common");
  const { settings } = useSettings();
  const { activeFile, activeTabId, displayContent, workspace } = useTabsContext();
  // The files sidebar ends with the sync state, so the bar only carries it
  // while that sidebar is not on screen.
  const layout = useContext(SidebarLayoutContext);
  const syncInSidebar = workspace !== null && layout?.filesVisible === true && !layout.compact;
  const noteZoomMap = useNoteZoomMap();
  // The saved font ratio, scaled by the active note tab's temporary multiplier
  // (Ctrl/Cmd +/-/0 or Ctrl/Cmd+scroll). Non-note tabs have no multiplier.
  const noteMultiplier = activeTabId ? (noteZoomMap?.[activeTabId] ?? 1) : 1;
  const zoomPercent = Math.round(
    (settings.appearance.fontSize / ZOOM_DEFAULT) * noteMultiplier * 100,
  );

  const views = useRegistryEntries(documentViews);

  if (!activeTabId) return null;

  const filePath = activeFile?.path;
  // Text stats and font zoom are for notes only. A plugin's view can project
  // text (a canvas its cards), which has no reading order.
  const hasView = !!filePath && documentViewFor(filePath, views) !== undefined;
  const isNote = displayContent != null && !hasView;
  const words = isNote ? countWords(displayContent) : 0;

  const fileType = filePath ? fileTypeLabel(filePath) : null;

  // Text stats lead; the spacer pushes everything about the file to the end.
  return (
    <div
      data-print-hide="true"
      className="status-bar flex items-center gap-4 px-[22px] min-h-[41px] border-t border-[var(--color-border)] text-xs text-[var(--color-text-secondary)] select-none shrink-0"
    >
      {isNote && (
        <>
          <span>{t("statusBar.words", { count: words, formatted: words.toLocaleString() })}</span>
          <span>{t("statusBar.readingTime", { count: readingMinutes(words) })}</span>
          {zoomPercent !== 100 && <span>{zoomPercent}%</span>}
        </>
      )}
      <span className="flex-1" />
      <PluginStatusBarItems />
      {fileType && <span>{fileType}</span>}
      {/* Every text file is read as UTF-8 (`read_file`), so this never varies. */}
      {displayContent != null && <span>UTF-8</span>}
      {onOpenSync && !syncInSidebar && <SyncStatusIndicator onOpenSync={onOpenSync} />}
    </div>
  );
}
