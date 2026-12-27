import { useTranslation } from "react-i18next";
import { ChevronLeftIcon } from "@/components/icons/ChevronLeftIcon";
import { ChevronRightIcon } from "@/components/icons/ChevronRightIcon";
import { PluginSidebarPanels } from "@/components/plugins/PluginSidebarPanels";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useTabsContext } from "@/contexts/TabsContext";
import { useActiveHeading } from "@/hooks/useActiveHeading";
import { OutlineSection } from "./OutlineSection";
import { PanelHeader } from "./PanelHeader";
import { ToolbarButton } from "./ToolbarButton";

interface OutlinePanelProps {
  /** The slot the panel sits in, as laid out left to right. The hide button's
   *  chevron points out of it, and mirrors with the layout in a right-to-left locale. */
  headerSide: "left" | "right";
}

/** The Outline panel body: the active document's headings plus any
 *  plugin-contributed sidebar panels. */
export function OutlinePanel({ headerSide }: OutlinePanelProps) {
  const { t } = useTranslation("common");
  const { tocEntries } = useTabsContext();
  const { toggleOutline } = useSidebarLayoutContext();
  const activeId = useActiveHeading(tocEntries);

  return (
    <div className="group/panel px-3.5 pb-3 not-first:pt-4 shrink-0">
      <PanelHeader
        label={t("sidebar.outline")}
        actions={
          <ToolbarButton
            title={t("sidebar.hideOutline")}
            command="toggle-outline-sidebar"
            onClick={toggleOutline}
          >
            {headerSide === "left" ? (
              <ChevronLeftIcon className="h-4 w-4" />
            ) : (
              <ChevronRightIcon className="h-4 w-4" />
            )}
          </ToolbarButton>
        }
      />
      <OutlineSection entries={tocEntries} activeId={activeId} />
      <PluginSidebarPanels />
    </div>
  );
}
