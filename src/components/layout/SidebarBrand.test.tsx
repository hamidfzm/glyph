import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsContext } from "@/contexts/SettingsContext";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { restoreMatchMedia, stubMatchMedia } from "@/test/matchMedia";
import { SidebarBrand } from "./SidebarBrand";

function renderBrand(theme: Settings["appearance"]["theme"], toggleFiles = vi.fn()) {
  const updateSettings = vi.fn();
  const settings = { ...DEFAULT_SETTINGS, appearance: { ...DEFAULT_SETTINGS.appearance, theme } };
  render(
    <SettingsContext.Provider
      value={{
        settings,
        updateSettings,
        resetSettings: vi.fn(),
        flushSettings: async () => true,
        loaded: true,
      }}
    >
      <SidebarLayoutContext.Provider value={sidebarLayoutValue({ toggleFiles })}>
        <SidebarBrand />
      </SidebarLayoutContext.Provider>
    </SettingsContext.Provider>,
  );
  return { updateSettings, toggleFiles };
}

describe("SidebarBrand", () => {
  afterEach(restoreMatchMedia);

  it("names the app", () => {
    renderBrand("light");
    expect(screen.getByText("Glyph")).toBeInTheDocument();
  });

  it.each([
    ["light", "dark", "false"],
    ["dark", "light", "true"],
  ] as const)("switches a %s theme to %s", (theme, next, pressed) => {
    const { updateSettings } = renderBrand(theme);
    const button = screen.getByRole("button", { name: "Toggle theme" });
    expect(button).toHaveAttribute("aria-pressed", pressed);
    fireEvent.click(button);
    expect(updateSettings).toHaveBeenCalledWith("appearance.theme", next);
  });

  it("leaves the system theme for its opposite, whichever the system is showing", () => {
    stubMatchMedia(true);
    const { updateSettings } = renderBrand("system");
    fireEvent.click(screen.getByRole("button", { name: "Toggle theme" }));
    expect(updateSettings).toHaveBeenCalledWith("appearance.theme", "light");
  });

  it("hides the files sidebar", () => {
    const { toggleFiles } = renderBrand("light");
    fireEvent.click(screen.getByRole("button", { name: "Hide files sidebar" }));
    expect(toggleFiles).toHaveBeenCalled();
  });
});
