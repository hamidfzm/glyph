import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Disposer } from "@/lib/plugins/types";
import { createBasemapSetting } from "./basemap";
import { createSettingsPanel } from "./settingsPanel";

function mountPanel(stored: boolean) {
  const save = vi.fn();
  const values: Record<string, unknown> = { basemap: stored };
  const basemap = createBasemapSetting({
    get: <T>(key: string) => values[key] as T | undefined,
    set: (key, value) => {
      values[key] = value;
      save(key, value);
    },
  });
  let language = "en";
  const listeners = new Set<() => void>();
  const i18n = {
    t: (key: string) => `${language} ${key}`,
    onLanguageChange(listener: () => void): Disposer {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const el = document.createElement("div");
  document.body.append(el);
  const cleanups: Disposer[] = [];
  createSettingsPanel(i18n, basemap).mount(el, (cleanup) => cleanups.push(cleanup));
  const setLanguage = (next: string) => {
    language = next;
    for (const listener of listeners) listener();
  };
  return { save, setLanguage, listeners, cleanups };
}

const checkbox = (name: string) => screen.getByRole("checkbox", { name });
const EN = "en glyph.core.maps:basemapSetting";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("the Maps settings panel", () => {
  it("shows and saves the basemap switch", () => {
    const { save } = mountPanel(false);
    expect(checkbox(EN)).not.toBeChecked();
    fireEvent.click(checkbox(EN));
    expect(save).toHaveBeenLastCalledWith("basemap", true);
    fireEvent.click(checkbox(EN));
    expect(save).toHaveBeenLastCalledWith("basemap", false);
  });

  it("opens switched on when the basemap is on", () => {
    mountPanel(true);
    expect(checkbox(EN)).toBeChecked();
  });

  it("follows the app's language until it is unmounted", () => {
    const { setLanguage, listeners, cleanups } = mountPanel(false);
    setLanguage("de");
    expect(checkbox("de glyph.core.maps:basemapSetting")).toBeInTheDocument();
    for (const cleanup of cleanups) cleanup();
    expect(listeners.size).toBe(0);
  });
});
