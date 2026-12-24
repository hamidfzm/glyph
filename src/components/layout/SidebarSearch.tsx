import { useTranslation } from "react-i18next";
import { SearchIcon } from "@/components/icons/SearchIcon";
import { usePlatform } from "@/hooks/usePlatform";
import { useSettings } from "@/hooks/useSettings";
import { formatAccelerator } from "@/lib/accelerator";
import { resolveBindings } from "@/lib/keybindings";
import { isMobile } from "@/lib/platform";

/** The search field in the sidebar. It opens the command palette, which is
 *  where files are found, and shows the palette's shortcut. */
export function SidebarSearch({ onOpen }: { onOpen: () => void }) {
  const { t } = useTranslation("common");
  const { settings } = useSettings();
  const platform = usePlatform();
  const binding = resolveBindings(settings.keybindings.overrides).get("open-command-palette");

  return (
    <button
      type="button"
      onClick={onOpen}
      className="pressable flex items-center gap-[9px] w-full mt-[13px] mb-[5px] px-[9px] py-2 rounded-[var(--glyph-radius)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] text-[length:var(--glyph-text-md)] text-start cursor-text"
    >
      <SearchIcon />
      <span className="flex-1 truncate">{t("sidebar.findFile")}</span>
      {binding && !isMobile(platform) && (
        <kbd className="font-[inherit] text-[length:var(--glyph-text-sm)] whitespace-nowrap">
          {formatAccelerator(binding, platform)}
        </kbd>
      )}
    </button>
  );
}
