import { describe, expect, it, vi } from "vitest";
import { createBasemapSetting } from "./basemap";

function settingsWith(stored: unknown) {
  const values: Record<string, unknown> = { basemap: stored };
  return {
    values,
    get: <T>(key: string) => values[key] as T | undefined,
    set: (key: string, value: unknown) => {
      values[key] = value;
    },
  };
}

describe("createBasemapSetting", () => {
  it.each([undefined, null, false, "true", 1, {}])("is off when %j is stored", (stored) => {
    expect(createBasemapSetting(settingsWith(stored)).isOn()).toBe(false);
  });

  it("stores a change and tells its listeners once it reads back", () => {
    const settings = settingsWith(undefined);
    const basemap = createBasemapSetting(settings);
    const seen: boolean[] = [];
    basemap.onChange(() => seen.push(basemap.isOn()));
    basemap.set(true);
    basemap.set(false);
    expect(seen).toEqual([true, false]);
    expect(settings.values.basemap).toBe(false);
  });

  it("stops telling a listener that was removed", () => {
    const basemap = createBasemapSetting(settingsWith(undefined));
    const listener = vi.fn();
    basemap.onChange(listener)();
    basemap.set(true);
    expect(listener).not.toHaveBeenCalled();
  });
});
