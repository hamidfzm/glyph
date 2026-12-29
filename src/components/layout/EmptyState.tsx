import { useTranslation } from "react-i18next";
import { FileTextIcon } from "@/components/icons/FileTextIcon";
import { FolderIcon } from "@/components/icons/FolderIcon";
import { FolderOpenIcon } from "@/components/icons/FolderOpenIcon";
import { NewFolderIcon } from "@/components/icons/NewFolderIcon";
import { NewNoteIcon } from "@/components/icons/NewNoteIcon";
import { PluginIcon } from "@/components/plugins/PluginIcon";
import { useTabsContext } from "@/contexts/TabsContext";
import { usePlatform } from "@/hooks/usePlatform";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { useSettings } from "@/hooks/useSettings";
import { formatAccelerator } from "@/lib/accelerator";
import { resolveBindings } from "@/lib/keybindings";
import { lastSegment, parentDir } from "@/lib/paths";
import { isMobile } from "@/lib/platform";
import { contributionKey } from "@/lib/plugins/contributionKey";
import { creatableViews, documentViews, newDocumentTitle } from "@/lib/plugins/documentViews";
import { EmptyStateRow } from "./EmptyStateRow";
import { FileIcon } from "./FileIcon";
import { GlyphMark } from "./GlyphMark";

const SECTION_TITLE_CLASS =
  "mb-1.5 px-2.5 text-[length:var(--glyph-text-sm)] font-semibold text-[var(--color-text-secondary)]";

/** The welcome screen, shown while no document is open: what to start, and the
 *  folders and files opened lately. With a folder open it starts notes in that
 *  folder. */
export function EmptyState() {
  const { t } = useTranslation("common");
  const { settings } = useSettings();
  const platform = usePlatform();
  const {
    workspace,
    openFile,
    newDocument,
    openFileDialog,
    openFolder,
    openWorkspace,
    createWorkspace,
    createNoteInWorkspace,
    createDocumentInWorkspace,
  } = useTabsContext();
  const newFromViews = creatableViews(useRegistryEntries(documentViews));
  const mobile = isMobile(platform);
  const bindings = resolveBindings(settings.keybindings.overrides);
  // A phone has no keyboard, no folder workspaces, and lends the app a picked
  // file only for the session, so a file read earlier may not open again.
  const shortcut = (command: string) => {
    const binding = bindings.get(command);
    return binding && !mobile ? (
      <kbd className="font-[family-name:inherit]">{formatAccelerator(binding, platform)}</kbd>
    ) : undefined;
  };
  const recentFiles = mobile ? [] : settings.behavior.recentFiles;
  const recentWorkspaces = mobile
    ? []
    : settings.behavior.recentWorkspaces.filter((root) => root !== workspace?.root);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] h-full overflow-y-auto p-8 select-none">
      {/* One column keeps to its own width, or the empty second one pushes it aside. */}
      <div
        className={`${recentFiles.length > 0 ? "w-[min(640px,100%)]" : "w-[min(440px,100%)]"} m-auto`}
      >
        <header className="flex items-center gap-3.5 mb-8 ps-2.5">
          <GlyphMark size={44} />
          <div className="min-w-0">
            <h2 className="text-2xl leading-tight font-semibold tracking-[-0.02em] text-[var(--color-text-primary)]">
              {workspace ? t("emptyState.folderHeading") : t("app.name")}
            </h2>
            <p className="text-[length:var(--glyph-text-md)] text-[var(--color-text-secondary)]">
              {workspace
                ? t("emptyState.folderHint")
                : t(mobile ? "emptyState.openHeading" : "emptyState.openHint")}
            </p>
          </div>
        </header>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-8">
          <div className="flex flex-col gap-8">
            <section>
              <h3 className={SECTION_TITLE_CLASS}>{t("emptyState.start")}</h3>
              {workspace ? (
                <>
                  <EmptyStateRow
                    icon={<NewNoteIcon />}
                    label={t("emptyState.newNote")}
                    onClick={createNoteInWorkspace}
                  />
                  {newFromViews.map((view) => (
                    <EmptyStateRow
                      key={contributionKey(view)}
                      icon={
                        view.create.icon ? <PluginIcon svg={view.create.icon} /> : <FileTextIcon />
                      }
                      label={newDocumentTitle(view)}
                      onClick={() => createDocumentInWorkspace(view)}
                    />
                  ))}
                </>
              ) : (
                <>
                  <EmptyStateRow
                    icon={<NewNoteIcon />}
                    label={t("emptyState.newDocument")}
                    onClick={newDocument}
                  />
                  <EmptyStateRow
                    icon={<FileTextIcon />}
                    label={t("emptyState.openFile")}
                    detail={shortcut("open")}
                    onClick={openFileDialog}
                  />
                  {!mobile && (
                    <>
                      <EmptyStateRow
                        icon={<FolderOpenIcon />}
                        label={t("emptyState.openFolder")}
                        detail={shortcut("open-folder")}
                        onClick={() => openFolder()}
                      />
                      <EmptyStateRow
                        icon={<NewFolderIcon />}
                        label={t("emptyState.newWorkspace")}
                        onClick={createWorkspace}
                      />
                    </>
                  )}
                </>
              )}
            </section>
            {recentWorkspaces.length > 0 && (
              <section>
                <h3 className={SECTION_TITLE_CLASS}>{t("emptyState.recentWorkspaces")}</h3>
                {recentWorkspaces.map((root) => (
                  <EmptyStateRow
                    key={root}
                    icon={<FolderIcon />}
                    label={lastSegment(root)}
                    detail={lastSegment(parentDir(root, ""))}
                    title={root}
                    onClick={() => openWorkspace(root)}
                  />
                ))}
              </section>
            )}
          </div>
          {recentFiles.length > 0 && (
            <section>
              <h3 className={SECTION_TITLE_CLASS}>{t("emptyState.recentFiles")}</h3>
              {recentFiles.map((path) => (
                <EmptyStateRow
                  key={path}
                  icon={<FileIcon path={path} />}
                  label={lastSegment(path)}
                  detail={lastSegment(parentDir(path, ""))}
                  title={path}
                  onClick={() => openFile(path)}
                />
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
