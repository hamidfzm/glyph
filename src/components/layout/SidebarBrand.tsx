import { useTranslation } from "react-i18next";
import { MoonIcon } from "@/components/icons/MoonIcon";
import { SidebarIcon } from "@/components/icons/SidebarIcon";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useSettings } from "@/hooks/useSettings";
import { systemTheme } from "@/hooks/useTheme";
import { GlyphMark } from "./GlyphMark";

const BUTTON_CLASS =
  "pressable flex items-center justify-center w-[33px] h-[33px] rounded-[7px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--glyph-hover)] transition-colors";

/** The row at the top of the files sidebar: the mark and name, the theme
 *  switch, and the button that hides the sidebar. */
export function SidebarBrand() {
  const { t } = useTranslation("common");
  const { settings, updateSettings } = useSettings();
  const { toggleFiles } = useSidebarLayoutContext();
  const { theme } = settings.appearance;
  const dark = (theme === "system" ? systemTheme() : theme) === "dark";

  return (
    <div className="flex items-center gap-[9px] h-[62px] shrink-0 px-1.5">
      <GlyphMark />
      <span className="text-[length:var(--glyph-text-lg)] font-semibold tracking-[-0.7px] text-[var(--color-text-primary)] me-auto">
        {t("app.name")}
      </span>
      <button
        type="button"
        className={`${BUTTON_CLASS} ${dark ? "bg-[var(--glyph-hover)] text-[var(--color-text-primary)]" : ""}`}
        onClick={() => updateSettings("appearance.theme", dark ? "light" : "dark")}
        title={t("sidebar.toggleTheme")}
        aria-label={t("sidebar.toggleTheme")}
        aria-pressed={dark}
      >
        <MoonIcon />
      </button>
      <button
        type="button"
        className={BUTTON_CLASS}
        onClick={toggleFiles}
        title={t("sidebar.hideFiles")}
        aria-label={t("sidebar.hideFiles")}
      >
        <SidebarIcon />
      </button>
    </div>
  );
}
