import type { Disposer, PluginSettingsApi } from "@/lib/plugins/types";

const KEY = "basemap";
// Each window of the app holds its own copy of a plugin's settings, so turning
// the basemap off is told to the others too, which stops their requests. Only
// "off" travels: a plugin's worker shares the app's origin and can post here,
// and what it says must never start a request the user did not ask for.
const CHANNEL = "glyph.core.maps:basemap";

/**
 * Whether maps load street tiles from OpenStreetMap. Off until the user turns
 * it on: a tile request tells the tile server which place a document shows.
 */
export interface BasemapSetting {
  isOn(): boolean;
  set(on: boolean): void;
  /** Run `listener` after each change, for the maps already on screen. */
  onChange(listener: () => void): Disposer;
  /** Stop hearing from the other windows. */
  close(): void;
}

// The settings still open in this window, oldest first. A reload activates the
// plugin's new instance before it deactivates the old one, so the one to close
// is the oldest: closing the newest would cut the live instance off.
const open: BasemapSetting[] = [];

/** Open the setting for one activation of the plugin. */
export function openBasemapSetting(settings: PluginSettingsApi): BasemapSetting {
  const basemap = createBasemapSetting(settings);
  open.push(basemap);
  return basemap;
}

/** Close the setting of the activation being torn down. */
export function closeOldestBasemapSetting(): void {
  open.shift()?.close();
}

export function createBasemapSetting(settings: PluginSettingsApi): BasemapSetting {
  const listeners = new Set<() => void>();
  // Strict: the stored value can be hand-edited, and only `true` is consent.
  let isOn = settings.get(KEY) === true;
  const apply = (on: boolean) => {
    isOn = on;
    for (const listener of listeners) listener();
  };
  // Older WebKit has no such channel; a window there keeps its copy until it restarts.
  const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL);
  if (channel) {
    channel.onmessage = (event) => {
      if (event.data === false) apply(false);
    };
  }

  return {
    isOn: () => isOn,
    set(on) {
      settings.set(KEY, on);
      apply(on);
      if (!on) channel?.postMessage(false);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: () => channel?.close(),
  };
}
