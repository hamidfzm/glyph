import type { Disposer, PluginSettingsApi } from "@/lib/plugins/types";

const KEY = "basemap";

/**
 * Whether maps load street tiles from OpenStreetMap. Off until the user turns
 * it on: a tile request tells the tile server which place a document shows.
 */
export interface BasemapSetting {
  isOn(): boolean;
  set(on: boolean): void;
  /** Run `listener` after each change, for the maps already on screen. */
  onChange(listener: () => void): Disposer;
}

export function createBasemapSetting(settings: PluginSettingsApi): BasemapSetting {
  const listeners = new Set<() => void>();
  return {
    // Strict: the stored value can be hand-edited, and only `true` is consent.
    isOn: () => settings.get(KEY) === true,
    set(on) {
      settings.set(KEY, on);
      for (const listener of listeners) listener();
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
