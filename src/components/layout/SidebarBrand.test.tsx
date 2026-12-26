import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppMenuContext, type AppMenuContextValue } from "@/contexts/AppMenuContext";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { appMenuValue } from "@/test/fixtures/appMenu";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { SidebarBrand } from "./SidebarBrand";

function renderBrand(toggleFiles = vi.fn(), menu: AppMenuContextValue | null = null) {
  render(
    <AppMenuContext.Provider value={menu}>
      <SidebarLayoutContext.Provider value={sidebarLayoutValue({ toggleFiles })}>
        <SidebarBrand />
      </SidebarLayoutContext.Provider>
    </AppMenuContext.Provider>,
  );
  return toggleFiles;
}

describe("SidebarBrand", () => {
  it("names the app", () => {
    renderBrand();
    expect(screen.getByText("Glyph")).toBeInTheDocument();
  });

  it("hides the files sidebar", () => {
    const toggleFiles = renderBrand();
    fireEvent.click(screen.getByRole("button", { name: "Hide files sidebar" }));
    expect(toggleFiles).toHaveBeenCalled();
  });

  // The theme is chosen in Settings, Appearance; the sidebar carries no switch for it.
  it("has the hide button as its only control", () => {
    renderBrand();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("opens the app menu from the mark, and drags the window, where Glyph draws the title bar", () => {
    const menu = appMenuValue();
    renderBrand(vi.fn(), menu);
    const mark = screen.getByRole("button", { name: "Glyph menu" });
    expect(mark.closest('[data-tauri-drag-region="deep"]')).toContainElement(
      screen.getByText("Glyph"),
    );
    fireEvent.click(mark);
    expect(menu.open).toHaveBeenCalledOnce();
  });

  it("lets a click on the mark close the menu its press already closed", () => {
    const menu = appMenuValue({ isOpen: true });
    renderBrand(vi.fn(), menu);
    const mark = screen.getByRole("button", { name: "Glyph menu" });
    fireEvent.pointerDown(mark);
    fireEvent.click(mark);
    expect(menu.open).not.toHaveBeenCalled();
  });
});
