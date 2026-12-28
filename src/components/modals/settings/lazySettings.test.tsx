import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { i18n } from "@/lib/i18n";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { SettingsModal } from "./lazySettings";

describe("lazySettings", { timeout: CHUNK_LOAD_TIMEOUT_MS }, () => {
  it("shows the settings modal once it and its text have loaded", async () => {
    const value: SettingsContextValue = {
      settings: DEFAULT_SETTINGS,
      updateSettings: vi.fn(),
      resetSettings: vi.fn(),
      flushSettings: async () => true,
      loaded: true,
    };
    let finish = () => {};
    const text = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.spyOn(i18n, "loadNamespaces").mockReturnValue(text);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
    );
    render(<SettingsModal open onClose={vi.fn()} tab="appearance" onTabChange={vi.fn()} />, {
      wrapper,
    });

    await act(async () => {
      await import("./SettingsModal");
    });
    expect(screen.queryByText("Settings")).toBeNull();
    finish();
    // Resolves once the dynamically imported chunk has loaded.
    expect(
      await screen.findByText("Settings", undefined, { timeout: CHUNK_LOAD_TIMEOUT_MS }),
    ).toBeInTheDocument();
  });
});
