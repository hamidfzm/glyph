import { memo } from "react";
import { createPortal } from "react-dom";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { MarkdownContent } from "@/components/markdown/MarkdownContent";
import { RenderError } from "@/components/RenderError";
import type { KeyedMarkdownMount } from "@/lib/plugins/markdownMounts";

/**
 * One `ctx.markdown.mount` render. Memoized: a view can mount hundreds, one by
 * one. Markdown that throws, as in another plugin's step, shows the error in its
 * place, and an export refuses it.
 */
export const MarkdownMount = memo(function MarkdownMount({ mount }: { mount: KeyedMarkdownMount }) {
  return createPortal(
    <ErrorBoundary fallback={<RenderError />} resetKeys={[mount]}>
      <MarkdownContent
        content={mount.markdown}
        filePath={mount.filePath}
        onTaskToggle={mount.onTaskToggle}
        showFrontmatter={false}
      />
    </ErrorBoundary>,
    mount.el,
  );
});
