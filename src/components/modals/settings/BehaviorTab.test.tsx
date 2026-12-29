import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { BehaviorTab } from "./BehaviorTab";

function setup(settings: Settings = DEFAULT_SETTINGS) {
  const updateSettings = vi.fn();
  const value: SettingsContextValue = {
    settings,
    updateSettings,
    resetSettings: vi.fn(),
    flushSettings: async () => true,
    loaded: true,
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
  );
  render(<BehaviorTab />, { wrapper });
  return { updateSettings };
}

describe("BehaviorTab", () => {
  it("toggles each file-handling option", () => {
    const { updateSettings } = setup();

    const [autoReload, autoSave, reopen, confirmLinks] = screen.getAllByRole("checkbox");
    fireEvent.click(autoReload);
    expect(updateSettings).toHaveBeenCalledWith("behavior.autoReload", false);
    fireEvent.click(autoSave);
    expect(updateSettings).toHaveBeenCalledWith("behavior.autoSave", false);
    fireEvent.click(reopen);
    expect(updateSettings).toHaveBeenCalledWith("behavior.reopenLastFile", true);
    fireEvent.click(confirmLinks);
    expect(updateSettings).toHaveBeenCalledWith("behavior.confirmExternalLinks", false);
  });

  it.each([
    ["recentFiles", "Clear Recent Files"],
    ["recentWorkspaces", "Clear Recent Workspaces"],
  ])("lists %s and clears them, and nothing else", (list, clear) => {
    const { updateSettings } = setup({
      ...DEFAULT_SETTINGS,
      behavior: { ...DEFAULT_SETTINGS.behavior, [list]: ["/p/a", "/p/b"] },
    });
    // Isolated, so a right-to-left name does not reorder the text around it.
    expect(screen.getByText("/p/a", { selector: "bdi" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: clear }));
    expect(updateSettings).toHaveBeenCalledExactlyOnceWith(`behavior.${list}`, []);
  });
});
