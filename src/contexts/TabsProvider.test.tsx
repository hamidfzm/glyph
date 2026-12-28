import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UnsavedChoice } from "@/components/modals/UnsavedChangesModal";
import { useTabs } from "@/hooks/useTabs";
import { createRegistry } from "@/lib/plugins/registry";
import type { TabViewEntry } from "@/lib/plugins/types";
import { EMPTY_SNAPSHOT } from "@/lib/vault";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import { PluginsContext } from "./PluginsContext";
import { useTabsContext } from "./TabsContext";
import { TabsProvider } from "./TabsProvider";

vi.mock("@/hooks/useTabs", () => ({ useTabs: vi.fn() }));

/** The slice of useTabs the provider itself reads; the rest is passed through. */
const tabsStub = {
  tabs: [],
  activeFile: null,
  workspace: null,
  workspaceFiles: [],
  snapshot: EMPTY_SNAPSHOT,
};

/** Render the provider and hand back the options it wired into useTabs. */
function renderProvider() {
  vi.mocked(useTabs).mockReturnValue(tabsStub as unknown as ReturnType<typeof useTabs>);
  render(<TabsProvider>{null}</TabsProvider>);
  const options = vi.mocked(useTabs).mock.calls.at(-1)?.[0];
  if (!options) throw new Error("useTabs was not called");
  return options;
}

describe("TabsProvider", () => {
  beforeEach(() => {
    vi.mocked(useTabs).mockReset();
  });

  it("tells the tabs no plugin tab view exists when there are no plugins", () => {
    const options = renderProvider();
    expect(options.pluginsReady).toBe(true);
    expect(options.tabViews).toEqual(new Set());
  });

  it("tells the tabs which plugin tab views are registered, and when plugins are loaded", () => {
    vi.mocked(useTabs).mockReturnValue(tabsStub as unknown as ReturnType<typeof useTabs>);
    const tabViews = createRegistry<TabViewEntry>();
    tabViews.register({ pluginId: "notes", id: "board", title: () => "Board", mount: () => {} });
    const plugins = pluginsContextValue({ tabViews, initialLoadDone: false });
    render(
      <PluginsContext.Provider value={plugins}>
        <TabsProvider>{null}</TabsProvider>
      </PluginsContext.Provider>,
    );
    const latest = () => vi.mocked(useTabs).mock.calls.at(-1)?.[0];
    expect(latest()?.pluginsReady).toBe(false);
    expect(latest()?.tabViews).toEqual(new Set(["notes/board"]));

    act(() => {
      tabViews.register({ pluginId: "slides", id: "deck", title: () => "Deck", mount: () => {} });
    });
    expect(latest()?.tabViews).toEqual(new Set(["notes/board", "slides/deck"]));
  });

  it("lets a view raise a notice and close it", () => {
    vi.mocked(useTabs).mockReturnValue(tabsStub as unknown as ReturnType<typeof useTabs>);
    const { result } = renderHook(useTabsContext, { wrapper: TabsProvider });
    act(() => result.current.showWorkspaceNotice({ key: "error.couldntShowMatch" }));
    expect(result.current.workspaceNotice).toEqual({ key: "error.couldntShowMatch" });
    act(() => result.current.dismissWorkspaceNotice());
    expect(result.current.workspaceNotice).toBeNull();
  });

  it("shows no prompt until a close asks for one", () => {
    renderProvider();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders the prompt for the close coordinator and resolves with the user's choice", async () => {
    const { confirmUnsaved } = renderProvider();

    let choice: Promise<UnsavedChoice> | undefined;
    act(() => {
      choice = confirmUnsaved(["/p/a.md"]);
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("a.md")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Don't Save" }));

    await expect(choice).resolves.toBe("discard");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders the link prompt before a rename rewrites links and resolves with the choice", async () => {
    const { confirmRelink } = renderProvider();

    let confirmed: Promise<boolean> | undefined;
    act(() => {
      confirmed = confirmRelink({
        root: "/p",
        files: [{ path: "/p/notes/a.md", links: 2 }],
        stranded: [],
        unsaved: [],
      });
    });
    // The prompt's code loads on first use.
    expect(await screen.findByText("notes/a.md")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Update Links" }));

    await expect(confirmed).resolves.toBe(true);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
