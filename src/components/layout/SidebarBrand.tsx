import { useTranslation } from "react-i18next";
import { SidebarIcon } from "@/components/icons/SidebarIcon";
import { useTitleBarDrag } from "@/contexts/AppMenuContext";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { AppMenuButton } from "./AppMenuButton";

/** The row at the top of the files sidebar: the mark and name, and the button
 *  that hides the sidebar. */
export function SidebarBrand() {
  const { t } = useTranslation("common");
  const { toggleFiles } = useSidebarLayoutContext();
  const titleBarDrag = useTitleBarDrag();

  return (
    <div
      className="flex items-center gap-[9px] h-[62px] shrink-0 px-1.5"
      data-tauri-drag-region={titleBarDrag}
    >
      <AppMenuButton />
      <span className="text-[length:var(--glyph-text-lg)] font-semibold tracking-[-0.7px] text-[var(--color-text-primary)] me-auto">
        {t("app.name")}
      </span>
      <button
        type="button"
        className="pressable flex items-center justify-center w-[33px] h-[33px] rounded-[7px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--glyph-hover)] transition-colors"
        onClick={toggleFiles}
        title={t("sidebar.hideFiles")}
        aria-label={t("sidebar.hideFiles")}
      >
        <SidebarIcon />
      </button>
    </div>
  );
}
