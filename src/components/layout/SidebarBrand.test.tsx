import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { SidebarBrand } from "./SidebarBrand";

function renderBrand(toggleFiles = vi.fn()) {
  render(
    <SidebarLayoutContext.Provider value={sidebarLayoutValue({ toggleFiles })}>
      <SidebarBrand />
    </SidebarLayoutContext.Provider>,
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
});
