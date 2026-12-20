import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsContext } from "@/contexts/SettingsContext";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { SidebarSearch } from "./SidebarSearch";

async function onPlatform(name: "windows" | "macos" | "android") {
  const { platform } = await import("@tauri-apps/plugin-os");
  vi.mocked(platform).mockReturnValue(name);
}

function renderSearch(overrides: Record<string, string> = {}) {
  const onOpen = vi.fn();
  const settings = {
    ...DEFAULT_SETTINGS,
    keybindings: { ...DEFAULT_SETTINGS.keybindings, overrides },
  };
  render(
    <SettingsContext.Provider
      value={{
        settings,
        updateSettings: vi.fn(),
        resetSettings: vi.fn(),
        flushSettings: async () => true,
        loaded: true,
      }}
    >
      <SidebarSearch onOpen={onOpen} />
    </SettingsContext.Provider>,
  );
  return onOpen;
}

describe("SidebarSearch", () => {
  afterEach(() => onPlatform("macos"));

  it("opens the command palette", async () => {
    await onPlatform("windows");
    const onOpen = renderSearch();
    fireEvent.click(screen.getByRole("button", { name: /Find a file/ }));
    expect(onOpen).toHaveBeenCalled();
  });

  it("shows the palette's shortcut", async () => {
    await onPlatform("windows");
    renderSearch();
    expect(screen.getByText("Ctrl+K")).toBeInTheDocument();
  });

  it("shows the shortcut the user moved the palette to", async () => {
    await onPlatform("windows");
    renderSearch({ "open-command-palette": "CmdOrCtrl+Shift+J" });
    expect(screen.getByText("Ctrl+Shift+J")).toBeInTheDocument();
  });

  it("shows no shortcut on a phone, which has no keyboard for it", async () => {
    await onPlatform("android");
    renderSearch();
    expect(screen.queryByText(/Ctrl/)).toBeNull();
  });
});
