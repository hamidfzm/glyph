import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { usePlatform } from "@/hooks/usePlatform";
import { lastSegment } from "@/lib/paths";
import { isMobile } from "@/lib/platform";
import { SidebarBrand } from "./SidebarBrand";
import { SidebarSearch } from "./SidebarSearch";

interface SidebarHeaderProps {
  workspaceRoot: string;
  onOpenPalette: () => void;
}

/** The part of the files sidebar that stays put while the rest scrolls: the
 *  brand row on a phone, which has no title bar, the workspace's name and the
 *  search field. */
export function SidebarHeader({ workspaceRoot, onOpenPalette }: SidebarHeaderProps) {
  const { compact, closeCompactPanels } = useSidebarLayoutContext();

  // On a phone the sidebar is a drawer over the document, and what the
  // palette opens would land behind it.
  const handleOpenSearch = () => {
    if (compact) closeCompactPanels();
    onOpenPalette();
  };

  return (
    <div className="shrink-0 px-3.5">
      {isMobile(usePlatform()) && <SidebarBrand />}
      <div
        dir="auto"
        className="w-fit max-w-full px-2 py-2.5 text-[length:var(--glyph-text-md)] font-semibold text-[var(--color-text-primary)] truncate"
        title={workspaceRoot}
      >
        {lastSegment(workspaceRoot)}
      </div>
      <SidebarSearch onOpen={handleOpenSearch} />
    </div>
  );
}
