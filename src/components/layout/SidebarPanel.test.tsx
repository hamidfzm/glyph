import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppMenuContext, type AppMenuContextValue } from "@/contexts/AppMenuContext";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { appMenuValue } from "@/test/fixtures/appMenu";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { SidebarPanel } from "./SidebarPanel";

function renderPanel(side: "left" | "right", menu: AppMenuContextValue | null) {
  return render(
    <AppMenuContext.Provider value={menu}>
      <SidebarLayoutContext.Provider value={sidebarLayoutValue()}>
        <SidebarPanel side={side} width={240} onWidthCommit={vi.fn()}>
          files
        </SidebarPanel>
      </SidebarLayoutContext.Provider>
    </AppMenuContext.Provider>,
  ).container.querySelector(".sidebar-title-strip");
}

// A plugin's panel can mount Markdown, which must not cover the window's buttons.
it("contains what its panels position", () => {
  renderPanel("left", null);
  expect(screen.getByText("files")).toHaveClass("markdown-host");
});

describe("SidebarPanel title strip", () => {
  it("leaves a draggable strip for the window buttons over a panel on the right", () => {
    expect(renderPanel("right", appMenuValue())).toHaveAttribute("data-tauri-drag-region", "deep");
  });

  it("leaves none over a panel on the left", () => {
    expect(renderPanel("left", appMenuValue())).toBeNull();
  });

  it("leaves none where the system draws the title bar", () => {
    expect(renderPanel("right", null)).toBeNull();
  });
});
