import { vi } from "vitest";
import { MarkdownMounts } from "@/components/plugins/MarkdownMounts";
import { PluginContextMenu } from "@/components/plugins/PluginContextMenu";
import { showContextMenu } from "@/lib/plugins/contextMenus";
import { mountMarkdown } from "@/lib/plugins/markdownMounts";
import type { ContextMenuContribution, Disposer, MarkdownMountOptions } from "@/lib/plugins/types";

export { isAppCovered } from "@/lib/appCover";

// The app's real markdown and menus for a core plugin's own tests, which may
// not import the app. A test renders `AppSurfaces` beside what it tests.

export const appServices = {
  mountMarkdown: (el: HTMLElement, markdown: string, options?: MarkdownMountOptions) =>
    mountMarkdown({ el, markdown, ...options }),
  showContextMenu(menu: ContextMenuContribution): Disposer {
    const close = showContextMenu({ ...menu, close: () => close() });
    return close;
  },
  imageUrl: vi.fn(async (path: string) => (path.endsWith(".png") ? `asset://${path}` : null)),
  openFile: vi.fn(),
  openExternal: vi.fn(),
};

export function AppSurfaces() {
  return (
    <>
      <MarkdownMounts />
      <PluginContextMenu />
    </>
  );
}
