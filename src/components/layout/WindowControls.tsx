import { useTranslation } from "react-i18next";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { MaximizeIcon } from "@/components/icons/MaximizeIcon";
import { MinimizeIcon } from "@/components/icons/MinimizeIcon";
import { RestoreIcon } from "@/components/icons/RestoreIcon";
import { useFillsScreen } from "@/hooks/useFillsScreen";
import { usePlatform } from "@/hooks/usePlatform";
import { useWindowState } from "@/hooks/useWindowState";
import { closeWindow, minimizeWindow, toggleMaximizeWindow } from "@/lib/windowCommands";
import { WindowButton } from "./WindowButton";

const ICON_SIZE = 14;

const DRAWN = {
  minimize: <MinimizeIcon size={ICON_SIZE} />,
  maximize: <MaximizeIcon size={ICON_SIZE} />,
  restore: <RestoreIcon size={ICON_SIZE} />,
  close: <CloseIcon size={ICON_SIZE} />,
};

// Windows' own caption glyphs, from the icon font every Windows 10 and 11 has
// (`.window-button-face` in title-bar.css names it).
const WINDOWS: typeof DRAWN = {
  minimize: <span aria-hidden="true">{"\uE921"}</span>,
  maximize: <span aria-hidden="true">{"\uE922"}</span>,
  restore: <span aria-hidden="true">{"\uE923"}</span>,
  close: <span aria-hidden="true">{"\uE8BB"}</span>,
};

/** Minimize, maximize and close, at the trailing end of the title bar, drawn as
 *  the system draws them, and the window's edge where it draws none (Linux). */
export function WindowControls() {
  const { t } = useTranslation("common");
  const isMaximized = useWindowState("isMaximized");
  const fillsScreen = useFillsScreen();
  const icons = usePlatform() === "windows" ? WINDOWS : DRAWN;

  return (
    <>
      {!isMaximized && !fillsScreen && <div className="glyph-window-edge" data-print-hide="true" />}
      <div className="window-controls" data-print-hide="true">
        <WindowButton label={t("titleBar.minimize")} onClick={minimizeWindow}>
          {icons.minimize}
        </WindowButton>
        <WindowButton
          label={isMaximized ? t("titleBar.restore") : t("titleBar.maximize")}
          onClick={toggleMaximizeWindow}
        >
          {isMaximized ? icons.restore : icons.maximize}
        </WindowButton>
        <WindowButton label={t("titleBar.close")} onClick={closeWindow} isClose>
          {icons.close}
        </WindowButton>
      </div>
    </>
  );
}
