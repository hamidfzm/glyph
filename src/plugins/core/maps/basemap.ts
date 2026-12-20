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
  /** Stop hearing "off" from elsewhere. */
  close(): void;
}

// One channel per window, shared by every open setting and open while any is.
// A reload, or a load a newer one overtook, activates and deactivates the
// plugin's instances in no fixed order, so nothing here is closed by whose it
// is: a deactivation gives up one share, and an "off" reaches every setting.
let channel: BroadcastChannel | null = null;
let shares = 0;
const turnOffs = new Set<() => void>();

function takeShare(turnOff: () => void): void {
  turnOffs.add(turnOff);
  shares++;
  // Older WebKit has no such channel; a window there keeps its copy until it restarts.
  if (shares > 1 || typeof BroadcastChannel === "undefined") return;
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event) => {
    if (event.data !== false) return;
    for (const off of turnOffs) off();
  };
}

/** Give up one setting's share of the window's channel, whichever setting's it is. */
export function releaseBasemapShare(): void {
  if (shares === 0) return;
  shares--;
  if (shares > 0) return;
  channel?.close();
  channel = null;
  turnOffs.clear();
}

export function createBasemapSetting(settings: PluginSettingsApi): BasemapSetting {
  const listeners = new Set<() => void>();
  // Strict: the stored value can be hand-edited, and only `true` is consent.
  let isOn = settings.get(KEY) === true;
  let isClosed = false;
  const apply = (on: boolean) => {
    isOn = on;
    for (const listener of listeners) listener();
  };
  const turnOff = () => apply(false);
  takeShare(turnOff);

  return {
    isOn: () => isOn,
    set(on) {
      settings.set(KEY, on);
      apply(on);
      if (on) return;
      channel?.postMessage(false);
      // A channel does not hear itself, and this window may hold a setting of
      // an instance the plugin has since replaced.
      for (const off of turnOffs) {
        if (off !== turnOff) off();
      }
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      if (isClosed) return;
      isClosed = true;
      turnOffs.delete(turnOff);
      releaseBasemapShare();
    },
  };
}
