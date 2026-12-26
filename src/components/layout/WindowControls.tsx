import { useTranslation } from "react-i18next";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { MaximizeIcon } from "@/components/icons/MaximizeIcon";
import { MinimizeIcon } from "@/components/icons/MinimizeIcon";
import { RestoreIcon } from "@/components/icons/RestoreIcon";
import { useWindowMaximized } from "@/hooks/useWindowMaximized";
import { closeWindow, minimizeWindow, toggleMaximizeWindow } from "@/lib/windowCommands";
import { WindowButton } from "./WindowButton";

const ICON_SIZE = 14;

/** Minimize, maximize and close, at the trailing end of the title row. */
export function WindowControls() {
  const { t } = useTranslation("common");
  const isMaximized = useWindowMaximized();

  return (
    <div className="window-controls" data-print-hide="true">
      <WindowButton label={t("titleBar.minimize")} onClick={minimizeWindow}>
        <MinimizeIcon size={ICON_SIZE} />
      </WindowButton>
      <WindowButton
        label={isMaximized ? t("titleBar.restore") : t("titleBar.maximize")}
        onClick={toggleMaximizeWindow}
      >
        {isMaximized ? <RestoreIcon size={ICON_SIZE} /> : <MaximizeIcon size={ICON_SIZE} />}
      </WindowButton>
      <WindowButton label={t("titleBar.close")} onClick={closeWindow} isClose>
        <CloseIcon size={ICON_SIZE} />
      </WindowButton>
    </div>
  );
}
