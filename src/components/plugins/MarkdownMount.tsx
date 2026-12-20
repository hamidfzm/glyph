import { memo } from "react";
import { createPortal } from "react-dom";
import { MarkdownContent } from "@/components/markdown/MarkdownContent";
import type { KeyedMarkdownMount } from "@/lib/plugins/markdownMounts";

/** One `ctx.markdown.mount` render. Memoized: a view can mount hundreds, one by one. */
export const MarkdownMount = memo(function MarkdownMount({ mount }: { mount: KeyedMarkdownMount }) {
  return createPortal(
    <MarkdownContent content={mount.markdown} filePath={mount.filePath} showFrontmatter={false} />,
    mount.el,
  );
});
