import type { MouseEventHandler } from "react";
import { useWorkspaceRoot } from "@/contexts/TabsContext";
import { foldersInside } from "@/lib/paths";

interface TabBreadcrumbProps {
  label: string;
  path?: string;
  dirty: boolean;
  onContextMenu: MouseEventHandler<HTMLElement>;
  onAuxClick: MouseEventHandler<HTMLElement>;
}

/** Where the only open document lives: its folders inside the workspace, then
 *  its name. Stands in for the tab strip, so it carries the tab's menu. */
export function TabBreadcrumb({
  label,
  path,
  dirty,
  onContextMenu,
  onAuxClick,
}: TabBreadcrumbProps) {
  const root = useWorkspaceRoot();
  const folders = path && root ? foldersInside(path, root) : [];

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: pointer affordances of the tab it stands in for (menu, middle-click close); the same commands are in the menu and on the keyboard
    <div
      className="tab-breadcrumb"
      title={path}
      onContextMenu={onContextMenu}
      onAuxClick={onAuxClick}
    >
      {folders.map((folder, depth) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: two folders on one path can share a name, and the list is rebuilt whole
        <span key={depth} className="tab-breadcrumb-folder">
          {folder}
        </span>
      ))}
      {dirty && <span className="tab-dirty-dot" />}
      <b className="tab-breadcrumb-name">{label}</b>
    </div>
  );
}
