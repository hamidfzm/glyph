import { Fragment, type MouseEventHandler } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLinkIcon } from "@/components/icons/ExternalLinkIcon";
import { useWorkspaceRoot } from "@/contexts/TabsContext";
import { folderOutside, foldersInside } from "@/lib/paths";

interface TabBreadcrumbProps {
  label: string;
  path?: string;
  dirty: boolean;
  onContextMenu: MouseEventHandler<HTMLElement>;
  /** The name was pressed: open the tab's menu below it. */
  onOpenMenu: (button: HTMLElement) => void;
  onAuxClick: MouseEventHandler<HTMLElement>;
}

/** Where the active document lives: its folders inside the workspace, or the
 *  marked folder of a file from outside it, then its name. Pressing the name opens the tab's menu. A phone shows no strip for a
 *  single tab, so there this is that tab's only handle. */
export function TabBreadcrumb({
  label,
  path,
  dirty,
  onContextMenu,
  onOpenMenu,
  onAuxClick,
}: TabBreadcrumbProps) {
  const { t } = useTranslation("common");
  const root = useWorkspaceRoot();
  const outside = path && root ? folderOutside(path, root) : null;
  const inside = path && root ? foldersInside(path, root) : [];
  const folders = outside ? [outside] : inside;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: pointer shortcuts only (right-click, middle-click close); the name button inside opens the same menu from the keyboard
    <div
      className="tab-breadcrumb"
      title={path}
      onContextMenu={onContextMenu}
      onAuxClick={onAuxClick}
    >
      {outside && <ExternalLinkIcon />}
      {folders.map((folder, depth) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: two folders on one path can share a name, and the list is rebuilt whole
        <Fragment key={depth}>
          <span className="tab-breadcrumb-folder" dir="auto">
            {folder}
          </span>
          <span className="tab-breadcrumb-sep" aria-hidden="true">
            /
          </span>
        </Fragment>
      ))}
      {dirty && <span className="tab-dirty-dot" />}
      <button
        type="button"
        className="tab-breadcrumb-name"
        dir="auto"
        data-tab-trigger=""
        aria-haspopup="menu"
        aria-label={t("tabBar.tabActions", { label })}
        onClick={(e) => onOpenMenu(e.currentTarget)}
      >
        {label}
      </button>
    </div>
  );
}
