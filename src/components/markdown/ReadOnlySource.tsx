import type { ComponentProps } from "react";
import { MarkdownViewer } from "./MarkdownViewer";

/**
 * A document's source as a highlighted code block under a `label`, for a type
 * Glyph cannot edit. Not the editor, whose autosave would write to the file.
 */
export function ReadOnlySource({
  label,
  ...viewer
}: { label: string } & ComponentProps<typeof MarkdownViewer>) {
  return (
    <div className="flex flex-col flex-1 min-h-0 min-w-0">
      <div
        data-print-hide="true"
        className="shrink-0 px-8 py-[0.4rem] text-[length:var(--glyph-text-sm)] text-[var(--color-text-secondary)] bg-[var(--color-surface-secondary)] border-b border-[var(--color-border)]"
      >
        {label}
      </div>
      <MarkdownViewer {...viewer} />
    </div>
  );
}
