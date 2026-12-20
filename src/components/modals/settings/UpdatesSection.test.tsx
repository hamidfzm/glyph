import { openUrl } from "@tauri-apps/plugin-opener";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { UPDATE_CHANNELS } from "@/lib/updateChannels";
import { checkForUpdate } from "@/lib/updateCheck";
import { UpdatesSection } from "./UpdatesSection";

vi.mock("@/lib/updateCheck", () => ({
  checkForUpdate: vi.fn(),
}));

const mockedCheck = vi.mocked(checkForUpdate);

function renderWith(overrides: Partial<SettingsContextValue> = {}) {
  const updateSettings = vi.fn();
  const value: SettingsContextValue = {
    settings: DEFAULT_SETTINGS,
    updateSettings,
    resetSettings: vi.fn(),
    flushSettings: async () => true,
    loaded: true,
    ...overrides,
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
  );
  render(<UpdatesSection />, { wrapper });
  return { updateSettings };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("UpdatesSection", () => {
  it("toggles the check-for-updates setting", async () => {
    const { updateSettings } = renderWith();
    await userEvent.click(screen.getByRole("checkbox"));
    expect(updateSettings).toHaveBeenCalledWith("behavior.checkForUpdates", false);
  });

  it("reports when already up to date", async () => {
    mockedCheck.mockResolvedValue({ status: "current", channel: UPDATE_CHANNELS.direct });
    renderWith();
    await userEvent.click(screen.getByRole("button", { name: "Check Now" }));
    expect(await screen.findByText(/on the latest version/i)).toBeInTheDocument();
  });

  it("offers a download link when an update is available", async () => {
    mockedCheck.mockResolvedValue({
      status: "available",
      latestVersion: "0.9.0",
      currentVersion: "0.8.1",
      channel: UPDATE_CHANNELS.direct,
    });
    renderWith();
    await userEvent.click(screen.getByRole("button", { name: "Check Now" }));

    expect(await screen.findByText(/Version 0\.9\.0 is available/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(openUrl).toHaveBeenCalledWith("https://github.com/hamidfzm/glyph/releases/latest");
  });

  it("names the package manager that has nothing newer", async () => {
    mockedCheck.mockResolvedValue({ status: "current", channel: UPDATE_CHANNELS.chocolatey });
    renderWith();
    await userEvent.click(screen.getByRole("button", { name: "Check Now" }));
    expect(
      await screen.findByText("You're on the latest version available from Chocolatey."),
    ).toBeInTheDocument();
  });

  it("shows the package manager's update command and page", async () => {
    mockedCheck.mockResolvedValue({
      status: "available",
      latestVersion: "0.9.0",
      currentVersion: "0.8.1",
      channel: UPDATE_CHANNELS.homebrewCask,
    });
    renderWith();
    await userEvent.click(screen.getByRole("button", { name: "Check Now" }));

    expect(
      await screen.findByText(/Version 0\.9\.0 is available from Homebrew/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("brew update && brew upgrade --cask glyph-md/tap/glyph"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy Update Command" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open Package Page" }));
    expect(openUrl).toHaveBeenCalledWith("https://github.com/glyph-md/homebrew-tap");
  });

  it("reports an error when the check fails", async () => {
    mockedCheck.mockResolvedValue({ status: "error" });
    renderWith();
    await userEvent.click(screen.getByRole("button", { name: "Check Now" }));
    expect(await screen.findByText(/Couldn't check for updates/i)).toBeInTheDocument();
  });
});
