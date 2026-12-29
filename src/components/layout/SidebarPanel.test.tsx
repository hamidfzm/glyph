import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { SidebarPanel } from "./SidebarPanel";

// A plugin's panel can mount Markdown, which must not cover the window's buttons.
it("contains what its panels position", () => {
  render(
    <SidebarLayoutContext.Provider value={sidebarLayoutValue()}>
      <SidebarPanel side="left" width={240} onWidthCommit={vi.fn()}>
        files
      </SidebarPanel>
    </SidebarLayoutContext.Provider>,
  );
  expect(screen.getByText("files")).toHaveClass("markdown-host");
});
