import { useTranslation } from "react-i18next";
import { PencilIcon } from "@/components/icons/PencilIcon";
import { SplitModeIcon } from "@/components/icons/SplitModeIcon";
import { ViewModeIcon } from "@/components/icons/ViewModeIcon";
import { useTabsContext } from "@/contexts/TabsContext";
import { useCanSplit } from "@/hooks/useMediaQuery";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { isCanvasFile } from "@/lib/canvasExtensions";
import { isRtl } from "@/lib/locales";
import { documentViewFor, documentViews } from "@/lib/plugins/documentViews";
import { EDITOR_MODE, effectiveEditorMode } from "@/lib/settings";
import type { FileTab } from "@/lib/tabs";
import { ActionBarButton } from "./ActionBarButton";

interface ModeSwitchProps {
  tabId: string;
  file: FileTab["file"];
}

/** Read, Edit and Split for a document, as one segmented control. */
export function ModeSwitch({ tabId, file }: ModeSwitchProps) {
  const { t } = useTranslation("common");
  const { setTabMode } = useTabsContext();
  const canSplit = useCanSplit();
  const views = useRegistryEntries(documentViews);
  const isOwnEditor =
    isCanvasFile(file.path) || documentViewFor(file.path, views)?.editable === true;
  // Split needs a source beside the document, which a canvas or a plugin's
  // editable view has none of, and a viewport wide enough for two panes.
  const showSplit = !isOwnEditor && canSplit;
  // The rendered mode: a tab stored as split shows as view on a narrow screen,
  // so the view button, not the (hidden) split button, reads as active.
  const shownMode = effectiveEditorMode(file.mode, canSplit);

  // Arrow keys walk the modes, in the direction the control is laid out.
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    // With a modifier the key is a shortcut of the system's or the app's.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const towardEnd = isRtl() ? "ArrowLeft" : "ArrowRight";
    const step = event.key === towardEnd ? 1 : -1;
    const buttons = [...event.currentTarget.querySelectorAll("button")];
    const focused = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(focused + step + buttons.length) % buttons.length]?.focus();
    event.preventDefault();
  };

  return (
    <div
      className="mode-switch"
      role="toolbar"
      aria-label={t("tabBar.modes")}
      onKeyDown={handleKeyDown}
    >
      <ActionBarButton
        onClick={() => setTabMode(tabId, EDITOR_MODE.view)}
        label={t("tabBar.viewMode")}
        title={t("tabBar.view")}
        active={shownMode === EDITOR_MODE.view}
      >
        <ViewModeIcon />
      </ActionBarButton>
      <ActionBarButton
        onClick={() => setTabMode(tabId, EDITOR_MODE.edit)}
        label={t("tabBar.editMode")}
        title={t("tabBar.edit")}
        command="toggle-edit"
        active={shownMode === EDITOR_MODE.edit}
      >
        <PencilIcon />
      </ActionBarButton>
      {showSplit && (
        <ActionBarButton
          onClick={() => setTabMode(tabId, EDITOR_MODE.split)}
          label={t("tabBar.splitMode")}
          title={t("tabBar.split")}
          active={file.mode === EDITOR_MODE.split}
        >
          <SplitModeIcon />
        </ActionBarButton>
      )}
    </div>
  );
}
