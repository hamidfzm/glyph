import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsContext } from "@/contexts/SettingsContext";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { SidebarBrand } from "./SidebarBrand";

/** Render with the theme on screen set the way the theme hook sets it: a class on the root. */
function renderBrand(dark: boolean, toggleFiles = vi.fn()) {
  document.documentElement.classList.toggle("dark", dark);
  const updateSettings = vi.fn();
  render(
    <SettingsContext.Provider
      value={{
        settings: DEFAULT_SETTINGS,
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
  // Unmount first: the component watches the class this removes.
  afterEach(() => {
    cleanup();
    document.documentElement.classList.remove("dark");
  });

  it("names the app", () => {
    renderBrand(false);
    expect(screen.getByText("Glyph")).toBeInTheDocument();
  });

  it.each([
    [false, "dark", "false"],
    [true, "light", "true"],
  ] as const)("with dark on screen %s, switches to %s", (dark, next, pressed) => {
    const { updateSettings } = renderBrand(dark);
    const button = screen.getByRole("button", { name: "Toggle theme" });
    expect(button).toHaveAttribute("aria-pressed", pressed);
    fireEvent.click(button);
    expect(updateSettings).toHaveBeenCalledWith("appearance.theme", next);
  });

  // Under the "system" setting the OS can flip the theme while the app is open.
  it("follows a theme change it did not make", async () => {
    const { updateSettings } = renderBrand(false);
    await act(async () => {
      document.documentElement.classList.add("dark");
    });
    const button = screen.getByRole("button", { name: "Toggle theme" });
    expect(button).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button);
    expect(updateSettings).toHaveBeenCalledWith("appearance.theme", "light");
  });

  it("hides the files sidebar", () => {
    const { toggleFiles } = renderBrand(false);
    fireEvent.click(screen.getByRole("button", { name: "Hide files sidebar" }));
    expect(toggleFiles).toHaveBeenCalled();
  });
});
