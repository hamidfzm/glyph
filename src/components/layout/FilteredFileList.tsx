import { useTranslation } from "react-i18next";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { ROW_CLASS, SELECTED_ROW_CLASS } from "@/components/layout/sidebarRowStyles";
import { ignoreHeldEnter } from "@/lib/keyboard";
import { relativeToRoot } from "@/lib/paths";
import { ToolbarButton } from "./ToolbarButton";

interface FilteredFileListProps {
  label: string;
  paths: readonly string[];
  workspaceRoot: string;
  activeFilePath?: string;
  onOpen: (path: string) => void;
  onClear: () => void;
}

// Replaces the file tree while a plugin filters it (the tags pane, by a tag):
// a flat list, since matches can sit in folders the tree hasn't loaded.
export function FilteredFileList({
  label,
  paths,
  workspaceRoot,
  activeFilePath,
  onOpen,
  onClear,
}: FilteredFileListProps) {
  const { t } = useTranslation("common");

  return (
    <section>
      <div className="flex items-center justify-between gap-2 px-2 mb-2">
        <h3
          dir="auto"
          className="text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider truncate"
        >
          {label}
        </h3>
        <ToolbarButton title={t("sidebar.clearFilter")} onClick={onClear}>
          <CloseIcon size={14} />
        </ToolbarButton>
      </div>
      <ul className="space-y-0.5">
        {paths.map((path) => (
          <li key={path}>
            <button
              type="button"
              onClick={() => onOpen(path)}
              onKeyDown={ignoreHeldEnter}
              data-tree-path={path}
              className={`block w-full text-start text-sm px-2 py-1 rounded-[var(--glyph-radius-sm)] transition-colors ${
                activeFilePath === path ? SELECTED_ROW_CLASS : ROW_CLASS
              }`}
              title={path}
            >
              <span className="block w-fit max-w-full truncate" dir="auto">
                {relativeToRoot(path, workspaceRoot)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
