import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { DocumentViewEntry } from "@/lib/plugins/types";
import { EDITOR_MODE, type EditorMode } from "@/lib/settings";
import type { DocumentFrameProps } from "./markdown/DocumentFrame";
import { ReadOnlySource } from "./markdown/ReadOnlySource";
import { PluginDocumentView } from "./plugins/PluginDocumentView";

interface DocumentViewPaneProps extends DocumentFrameProps {
  /** The plugin view for the file; without one its source shows in every mode. */
  view: DocumentViewEntry | undefined;
  filePath: string;
  content: string;
  /** Already resolved against the viewport (see effectiveEditorMode). */
  mode: EditorMode;
}

/**
 * A document a plugin draws. Such documents are read-only, so the three modes
 * map to views rather than editors: the plugin's view, its view beside the
 * source, and the source. None opens the markdown editor, whose autosave would
 * write to the file.
 */
export function DocumentViewPane({
  view,
  filePath,
  content,
  mode,
  ...frame
}: DocumentViewPaneProps) {
  const { t } = useTranslation("common");
  const [failedView, setFailedView] = useState<DocumentViewEntry | null>(null);

  if (!view || view === failedView || mode === EDITOR_MODE.edit) {
    return (
      <ReadOnlySource
        label={t("sourceView.banner")}
        filePath={filePath}
        content={content}
        {...frame}
      />
    );
  }

  const rendered = (
    <PluginDocumentView
      view={view}
      filePath={filePath}
      content={content}
      onError={setFailedView}
      {...frame}
    />
  );
  if (mode === EDITOR_MODE.view) return rendered;

  // Search and scroll tracking belong to the rendered pane, the primary
  // content; the source scrolls on its own.
  return (
    <div className="split-view flex h-full w-full">
      <div className="split-view-editor flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden border-e border-[var(--color-border)]">
        <ReadOnlySource
          label={t("sourceView.paneLabel")}
          filePath={filePath}
          content={content}
          searchOpen={false}
          onSearchClose={frame.onSearchClose}
        />
      </div>
      <div className="split-view-preview flex flex-1 min-w-0 min-h-0 overflow-hidden">
        {rendered}
      </div>
    </div>
  );
}
