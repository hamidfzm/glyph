import { platform } from "@tauri-apps/plugin-os";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { TabsWrapper, tabsContextValue } from "@/test/fixtures/tabsContext";
import { SidebarHeader } from "./SidebarHeader";

function renderHeader() {
  render(
    <SidebarLayoutContext.Provider value={sidebarLayoutValue()}>
      <TabsWrapper value={tabsContextValue()}>
        <SidebarHeader workspaceRoot="/home/me/notes" onOpenPalette={vi.fn()} />
      </TabsWrapper>
    </SidebarLayoutContext.Provider>,
  );
}

describe("SidebarHeader", () => {
  afterEach(() => vi.mocked(platform).mockReturnValue("macos"));

  it("starts with the workspace's name under the title bar", () => {
    renderHeader();
    expect(screen.getByText("notes")).toBeInTheDocument();
    expect(screen.queryByText("Glyph")).toBeNull();
  });

  it("keeps the brand row on a phone, which has no title bar", () => {
    vi.mocked(platform).mockReturnValue("ios");
    renderHeader();
    expect(screen.getByText("Glyph")).toBeInTheDocument();
  });
});
