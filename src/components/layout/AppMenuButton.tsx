import { type MouseEvent, useRef } from "react";
import { useTranslation } from "react-i18next";
import { MenuIcon } from "@/components/icons/MenuIcon";
import { useAppMenu } from "@/contexts/AppMenuContext";

/** The button of the app menu, where the system has no menu bar. */
export function AppMenuButton() {
  const { t } = useTranslation("common");
  const menu = useAppMenu();
  // The press that lands here closes an open menu before the click arrives.
  const wasOpen = useRef(false);
  if (!menu) return null;

  const handleClick = (e: MouseEvent) => {
    // A click from the keyboard has no detail, and no press of its own before it.
    // Close again here for a menu that is still loading, which no press closes.
    if (e.detail && wasOpen.current) menu.close();
    else menu.open();
  };

  return (
    <button
      ref={menu.buttonRef}
      type="button"
      className="mode-toggle-btn"
      aria-label={t("titleBar.menu")}
      data-tip={t("titleBar.menu")}
      aria-haspopup="menu"
      aria-expanded={menu.isOpen}
      onPointerDown={() => {
        wasOpen.current = menu.isOpen;
      }}
      // Keep the focus where it is: the Edit commands act on it.
      onMouseDown={(e) => e.preventDefault()}
      onClick={handleClick}
    >
      <MenuIcon />
    </button>
  );
}
