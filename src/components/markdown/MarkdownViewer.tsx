import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDocumentMarkdown } from "@/hooks/useDocumentMarkdown";
import type { FencedBlock } from "@/lib/fencedBlockEdit";
import { DocumentFrame, type DocumentFrameProps } from "./DocumentFrame";
import { MarkdownContent } from "./MarkdownContent";

interface MarkdownViewerProps extends DocumentFrameProps {
  content: string;
  filePath?: string;
  workspaceFiles?: string[];
  onOpenWikilink?: (path: string, heading?: string) => void;
  onOpenRelativeFile?: (path: string) => void;
  onTaskToggle?: (line: number) => void;
  onFencedBlockEdit?: (block: FencedBlock, code: string) => Promise<boolean>;
  /** Stamp `data-line` on top-level blocks, for split view scroll sync. */
  sourceLines?: boolean;
}

export function MarkdownViewer({
  content,
  filePath,
  workspaceFiles,
  onOpenWikilink,
  onOpenRelativeFile,
  onTaskToggle,
  onFencedBlockEdit,
  sourceLines,
  ...frame
}: MarkdownViewerProps) {
  const contentRef = useRef<HTMLDivElement>(null);

  const { t } = useTranslation("common");
  const markdown = useDocumentMarkdown(filePath, content);

  // MDX files render as plain markdown; JSX components are not evaluated
  // (see #77). A per-file notice beats silently showing broken output.
  const isMdx = filePath?.toLowerCase().endsWith(".mdx") ?? false;

  return (
    <DocumentFrame contentRef={contentRef} {...frame}>
      {isMdx && (
        <div
          role="note"
          data-print-hide="true"
          className="mx-8 mt-4 px-3 py-2 rounded border border-[var(--color-border)] border-s-4 border-s-[var(--color-warning,#b45309)] bg-[var(--color-banner-bg)] text-sm text-[var(--color-text-secondary)] select-none"
        >
          {t("mdxNotice.body")}
        </div>
      )}
      {/* dir="auto" resolves the document's base direction from its first
          strong character, so a fully-RTL file lays out RTL (list markers,
          blockquote borders, tables). Mixed-direction blocks are handled
          per-element via `unicode-bidi: plaintext` in markdown.css. */}
      <div ref={contentRef} className="markdown-body px-8 py-6" dir="auto">
        <MarkdownContent
          content={markdown}
          filePath={filePath}
          workspaceFiles={workspaceFiles}
          onOpenWikilink={onOpenWikilink}
          onOpenRelativeFile={onOpenRelativeFile}
          onTaskToggle={onTaskToggle}
          onFencedBlockEdit={onFencedBlockEdit}
          sourceLines={sourceLines}
        />
      </div>
    </DocumentFrame>
  );
}
