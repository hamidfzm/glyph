import type { ComponentProps } from "react";
import { useTabsContext } from "@/contexts/TabsContext";
import { liveContentOf } from "@/lib/tabs";
import { ErrorBoundary } from "./ErrorBoundary";
import { RenderError } from "./RenderError";
import { TabContent } from "./TabContent";

/**
 * The active tab's content, with an error in it kept inside the pane. Rendered
 * Markdown has a boundary of its own (see MarkdownContent); this one is for the
 * rest: an image, an editor. A plugin's view draws in a root of its own, so what
 * it throws while drawing is its own to catch.
 */
export function DocumentPane(props: ComponentProps<typeof TabContent>) {
  const { activeTabId, activeFile } = useTabsContext();
  return (
    <ErrorBoundary
      // Marked up as a document, so an export finds the error and refuses with it.
      fallback={
        <div data-scroll-container="" className="flex-1">
          <div className="markdown-body px-8 py-6">
            <RenderError />
          </div>
        </div>
      }
      resetKeys={[
        activeTabId,
        activeFile?.path,
        activeFile?.mode,
        activeFile && liveContentOf(activeFile),
      ]}
    >
      <TabContent {...props} />
    </ErrorBoundary>
  );
}
