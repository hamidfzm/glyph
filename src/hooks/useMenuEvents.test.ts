import { listen } from "@tauri-apps/api/event";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type MenuEventHandlers, useMenuEvents } from "./useMenuEvents";

function noopHandlers(overrides: Partial<MenuEventHandlers> = {}): MenuEventHandlers {
  return {
    newDocument: vi.fn(),
    openFile: vi.fn(),
    openFolder: vi.fn(),
    newWorkspace: vi.fn(),
    save: vi.fn(),
    toggleAutoSave: vi.fn(),
    closeTab: vi.fn(),
    closeWorkspace: vi.fn(),
    closeWindow: vi.fn(),
    toggleFilesSidebar: vi.fn(),
    toggleOutlineSidebar: vi.fn(),
    toggleFocusMode: vi.fn(),
    resetView: vi.fn(),
    openSettings: vi.fn(),
    managePlugins: vi.fn(),
    find: vi.fn(),
    searchWorkspace: vi.fn(),
    toggleEdit: vi.fn(),
    print: vi.fn(),
    exportHtml: vi.fn(),
    exportDocx: vi.fn(),
    exportEpub: vi.fn(),
    exportPdf: vi.fn(),
    exportWebsite: vi.fn(),
    copyShareLink: vi.fn(),
    workspaceSettings: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    zoomReset: vi.fn(),
    aiAction: vi.fn(),
    aiChat: vi.fn(),
    readAloud: vi.fn(),
    documentation: vi.fn(),
    releaseNotes: vi.fn(),
    reportIssue: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(listen).mockReset();
});

describe("useMenuEvents", () => {
  it("subscribes to every menu-* channel", () => {
    vi.mocked(listen).mockResolvedValue(() => {});
    renderHook(() => useMenuEvents(noopHandlers()));
    const channels = vi.mocked(listen).mock.calls.map((c) => c[0]);
    expect(channels).toEqual(
      expect.arrayContaining([
        "menu-new",
        "menu-open-file",
        "menu-open-folder",
        "menu-new-workspace",
        "menu-save",
        "menu-toggle-auto-save",
        "menu-close-tab",
        "menu-close-workspace",
        "menu-toggle-files-sidebar",
        "menu-toggle-outline-sidebar",
        "menu-toggle-focus-mode",
        "menu-reset-view",
        "menu-open-settings",
        "menu-manage-plugins",
        "menu-find",
        "menu-toggle-edit",
        "menu-print",
        "menu-export-html",
        "menu-export-docx",
        "menu-export-epub",
        "menu-export-pdf",
        "menu-export-website",
        "menu-copy-share-link",
        "menu-workspace-settings",
        "menu-zoom-in",
        "menu-zoom-out",
        "menu-zoom-reset",
        "menu-ai-action",
        "menu-ai-chat",
        "menu-ai-read-aloud",
        "menu-documentation",
        "menu-release-notes",
        "menu-report-issue",
      ]),
    );
  });

  it("invokes the handler the listener was bound with", () => {
    const captured: Record<string, (event: { payload: unknown }) => void> = {};
    vi.mocked(listen).mockImplementation(((name: string, cb: (e: { payload: unknown }) => void) => {
      captured[name] = cb;
      return Promise.resolve(() => {});
    }) as unknown as typeof listen);

    const handlers = noopHandlers();
    renderHook(() => useMenuEvents(handlers));

    captured["menu-open-file"]?.({ payload: undefined });
    expect(handlers.openFile).toHaveBeenCalled();

    captured["menu-toggle-focus-mode"]?.({ payload: undefined });
    expect(handlers.toggleFocusMode).toHaveBeenCalled();

    captured["menu-ai-action"]?.({ payload: "summarize" });
    expect(handlers.aiAction).toHaveBeenCalledWith("summarize");
  });

  it("unsubscribes on unmount", async () => {
    const unsubscribe = vi.fn();
    vi.mocked(listen).mockResolvedValue(unsubscribe);
    const { unmount } = renderHook(() => useMenuEvents(noopHandlers()));
    unmount();
    // unsubscribes are awaited inside the cleanup; flush microtasks.
    await Promise.resolve();
    await Promise.resolve();
    expect(unsubscribe).toHaveBeenCalled();
  });
});
