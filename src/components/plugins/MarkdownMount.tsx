import { memo } from "react";
import { createPortal } from "react-dom";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { MarkdownContent } from "@/components/markdown/MarkdownContent";
import type { KeyedMarkdownMount } from "@/lib/plugins/markdownMounts";

/**
 * One `ctx.markdown.mount` render. Memoized: a view can mount hundreds, one by
 * one. Markdown that throws, as in another plugin's step, shows as its text
 * until the element is mounted again.
 */
export const MarkdownMount = memo(function MarkdownMount({ mount }: { mount: KeyedMarkdownMount }) {
  return createPortal(
    <ErrorBoundary fallback={<pre>{mount.markdown}</pre>} resetKey={mount}>
      <MarkdownContent content={mount.markdown} filePath={mount.filePath} showFrontmatter={false} />
    </ErrorBoundary>,
    mount.el,
  );
});
