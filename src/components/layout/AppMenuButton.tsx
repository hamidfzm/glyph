import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useAppMenu } from "@/contexts/AppMenuContext";
import { GlyphMark } from "./GlyphMark";

/** The Glyph mark: the button of the app menu, or just the mark where the
 *  system supplies the menu bar. */
export function AppMenuButton() {
  const { t } = useTranslation("common");
  const menu = useAppMenu();
  // The press that lands here closes an open menu before the click arrives.
  const wasOpen = useRef(false);
  if (!menu) return <GlyphMark />;

  const handleClick = () => {
    // Again here for a menu that is still loading, which no press closes.
    if (wasOpen.current) menu.close();
    else menu.open();
    wasOpen.current = false;
  };

  return (
    <button
      ref={menu.markRef}
      type="button"
      className="pressable shrink-0 -m-1 p-1 rounded-[10px] hover:bg-[var(--glyph-hover)] aria-expanded:bg-[var(--glyph-hover)] transition-colors"
      aria-label={t("titleBar.menu")}
      title={t("titleBar.menu")}
      aria-haspopup="menu"
      aria-expanded={menu.isOpen}
      onPointerDown={() => {
        wasOpen.current = menu.isOpen;
      }}
      // Keep the focus where it is: the Edit commands act on it.
      onMouseDown={(e) => e.preventDefault()}
      onClick={handleClick}
    >
      <GlyphMark />
    </button>
  );
}
