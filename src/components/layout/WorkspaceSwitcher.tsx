import { type MouseEvent, useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRightIcon } from "@/components/icons/ChevronRightIcon";
import { FolderIcon } from "@/components/icons/FolderIcon";
import { FolderOpenIcon } from "@/components/icons/FolderOpenIcon";
import { ContextMenu } from "@/components/menu/ContextMenu";
import { useSidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { useTabsContext } from "@/contexts/TabsContext";
import { useSettings } from "@/hooks/useSettings";
import type { ContextMenuItem } from "@/lib/contextMenuItems";
import type { ContextMenuPoint } from "@/lib/contextMenuPoint";
import { isRtl } from "@/lib/locales";
import { lastSegment, parentDir } from "@/lib/paths";

/** The workspace's name, which opens a menu of the other folders opened lately. */
export function WorkspaceSwitcher({ workspaceRoot }: { workspaceRoot: string }) {
  const { t } = useTranslation("common");
  const { settings } = useSettings();
  const { openWorkspace, openFolder } = useTabsContext();
  const { compact, closeCompactPanels } = useSidebarLayoutContext();
  const [placement, setPlacement] = useState<(ContextMenuPoint & { trigger: HTMLElement }) | null>(
    null,
  );
  const close = useCallback(() => setPlacement(null), []);
  // The press that lands on the button closes an open menu before the click arrives.
  const wasOpen = useRef(false);

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (e.detail && wasOpen.current) return;
    const trigger = e.currentTarget;
    const rect = trigger.getBoundingClientRect();
    const alignRight = isRtl();
    setPlacement({ x: alignRight ? rect.right : rect.left, y: rect.bottom, alignRight, trigger });
  };

  // The drawer would cover the notice of a folder that does not open.
  const handleOpen = (open: () => void) => () => {
    if (compact) closeCompactPanels();
    open();
  };

  const recent = settings.behavior.recentWorkspaces.filter((root) => root !== workspaceRoot);
  const items: ContextMenuItem[] = recent.map((root) => ({
    kind: "action",
    label: lastSegment(root),
    isName: true,
    detail: lastSegment(parentDir(root, "")),
    icon: <FolderIcon />,
    onSelect: handleOpen(() => openWorkspace(root)),
  }));
  if (recent.length > 0) items.push({ kind: "separator" });
  items.push({
    kind: "action",
    label: t("emptyState.openFolder"),
    icon: <FolderOpenIcon />,
    onSelect: handleOpen(() => openFolder()),
  });

  return (
    <>
      <button
        type="button"
        title={workspaceRoot}
        aria-haspopup="menu"
        aria-expanded={placement !== null}
        onPointerDown={() => {
          wasOpen.current = placement !== null;
        }}
        onClick={handleClick}
        className="flex items-center gap-1.5 w-fit max-w-full my-1 px-2 py-1.5 rounded-[var(--glyph-radius-sm)] text-[length:var(--glyph-text-md)] font-semibold text-[var(--color-text-primary)] hover:bg-[var(--glyph-hover)] active:bg-[var(--glyph-press)] aria-expanded:bg-[var(--glyph-hover)]"
      >
        <span dir="auto" className="truncate">
          {lastSegment(workspaceRoot)}
        </span>
        <span className="flex shrink-0 text-[var(--color-text-secondary)]">
          <ChevronRightIcon expanded />
        </span>
      </button>
      <ContextMenu
        menu={placement && { ...placement, label: t("sidebar.switchWorkspace"), items }}
        onClose={close}
      />
    </>
  );
}
