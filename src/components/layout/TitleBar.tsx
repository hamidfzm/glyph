import { useTranslation } from "react-i18next";
import { PlusIcon } from "@/components/icons/PlusIcon";
import { SidebarIcon } from "@/components/icons/SidebarIcon";
import { ContextMenu } from "@/components/menu/ContextMenu";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useTabsContext } from "@/contexts/TabsContext";
import { usePlatform } from "@/hooks/usePlatform";
import { useTabContextMenu } from "@/hooks/useTabContextMenu";
import { useTitleBarLead } from "@/hooks/useTitleBarLead";
import { useWindowState } from "@/hooks/useWindowState";
import { hasInAppTitleBar, isMac } from "@/lib/platform";
import { ActionBarButton } from "./ActionBarButton";
import { AppMenuButton } from "./AppMenuButton";
import { TabStrip } from "./TabStrip";
import { WindowControls } from "./WindowControls";

/** The window's top row on the desktop, with the open tabs in it. macOS draws
 *  its traffic lights over the row; elsewhere Glyph adds the app menu and the
 *  window's buttons. "deep" lets Tauri drag the window by any part that is not
 *  a button or a tab, and maximize it on a double click. */
export function TitleBar() {
  const { t } = useTranslation("common");
  const platform = usePlatform();
  const { workspace, newDocument } = useTabsContext();
  const { filesVisible, toggleFiles } = useSidebarLayoutContext();
  const { menu, openAt, close } = useTabContextMenu();
  const isFullscreen = useWindowState("isFullscreen");
  const hasTrafficLights = isMac(platform) && !isFullscreen;
  const leadRef = useTitleBarLead(hasTrafficLights);

  return (
    <div
      className="window-bar"
      data-print-hide="true"
      data-tauri-drag-region="deep"
      data-traffic-lights={hasTrafficLights || undefined}
    >
      <div ref={leadRef} className="window-bar-lead">
        <AppMenuButton />
        {workspace && (
          <ActionBarButton
            onClick={toggleFiles}
            label={filesVisible ? t("sidebar.hideFiles") : t("sidebar.showFiles")}
            command="toggle-files-sidebar"
          >
            <SidebarIcon />
          </ActionBarButton>
        )}
      </div>
      <TabStrip onContextMenu={openAt} />
      <ActionBarButton onClick={newDocument} label={t("emptyState.newDocument")} command="new">
        <PlusIcon />
      </ActionBarButton>
      {hasInAppTitleBar(platform) && <WindowControls />}
      <ContextMenu menu={menu} onClose={close} />
    </div>
  );
}
