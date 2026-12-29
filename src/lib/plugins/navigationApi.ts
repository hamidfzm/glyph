import { isExternalLinkUrl } from "@/lib/externalLink";
import type { NavigationApi } from "./types";
import { resolveWorkspacePath } from "./workspacePath";

type FileOpener = (path: string, line?: number) => void;
type LinkOpener = (url: string) => void;

// Set by usePluginAppBridge: opening a file belongs to the tabs context, which
// the plain modules building the plugin context cannot reach.
let fileOpener: FileOpener | null = null;

export function setPluginFileOpener(next: FileOpener | null): void {
  fileOpener = next;
}

// Set there too: whether to ask first is a setting.
let linkOpener: LinkOpener | null = null;

export function setPluginLinkOpener(next: LinkOpener | null): void {
  linkOpener = next;
}

/**
 * Lets a plugin open web links, and workspace files by absolute path or
 * relative to the workspace root. The path is normalized to the one spelling
 * the tabs know a file by, so a note already open is switched to rather than
 * opened twice. The read itself still passes the backend grant check like any
 * other open.
 */
export function createNavigationApi(getRoot: () => string | null): NavigationApi {
  return {
    openFile(path, options) {
      const root = getRoot();
      if (!root) throw new Error("no workspace is open");
      const target = resolveWorkspacePath(root, path);
      if (!target) throw new Error(`path is outside the workspace: ${path}`);
      fileOpener?.(target, options?.line);
    },
    openExternal(url) {
      if (typeof url !== "string" || !isExternalLinkUrl(url)) {
        throw new Error(`not a link the app opens outside: ${url}`);
      }
      linkOpener?.(url);
    },
  };
}
