import { afterEach, describe, expect, it, vi } from "vitest";
import { type BasemapSetting, createBasemapSetting, releaseBasemapShare } from "./basemap";

const opened: BasemapSetting[] = [];

/** A window's copy of the setting, over what that window stored. */
function openWindow(stored?: unknown) {
  const values: Record<string, unknown> = { basemap: stored };
  const basemap = createBasemapSetting({
    get: <T>(key: string) => values[key] as T | undefined,
    set: (key: string, value: unknown) => {
      values[key] = value;
    },
  });
  opened.push(basemap);
  return { basemap, values };
}

afterEach(() => {
  for (const basemap of opened.splice(0)) basemap.close();
  vi.unstubAllGlobals();
});

describe("createBasemapSetting", () => {
  it.each([undefined, null, false, "true", 1, {}])("is off when %j is stored", (stored) => {
    expect(openWindow(stored).basemap.isOn()).toBe(false);
  });

  it("stores a change and tells its listeners once it reads back", () => {
    const { basemap, values } = openWindow();
    const seen: boolean[] = [];
    basemap.onChange(() => seen.push(basemap.isOn()));
    basemap.set(true);
    basemap.set(false);
    expect(seen).toEqual([true, false]);
    expect(values.basemap).toBe(false);
  });

  it("stops telling a listener that was removed", () => {
    const { basemap } = openWindow();
    const listener = vi.fn();
    basemap.onChange(listener)();
    basemap.set(true);
    expect(listener).not.toHaveBeenCalled();
  });

  it("turns off in every other window when one window turns it off", async () => {
    const here = openWindow(true);
    const there = openWindow(true);
    const seen: boolean[] = [];
    there.basemap.onChange(() => seen.push(there.basemap.isOn()));

    here.basemap.set(false);
    await vi.waitFor(() => expect(seen).toEqual([false]));
    // The window that made the change stored it; the other stores nothing.
    expect(here.values.basemap).toBe(false);
    expect(there.values.basemap).toBe(true);
  });

  it("never turns on from what another window, or a plugin's worker, says", async () => {
    const here = openWindow(false);
    const there = openWindow(false);
    const witness = openWindow(true);
    const other = new BroadcastChannel("glyph.core.maps:basemap");
    try {
      here.basemap.set(true);
      for (const said of [true, "true", 1, { on: true }, null]) other.postMessage(said);
      // Posted last, on the same channel: once it lands, all the rest have.
      other.postMessage(false);
      await vi.waitFor(() => expect(witness.basemap.isOn()).toBe(false));
      expect(there.basemap.isOn()).toBe(false);
    } finally {
      other.close();
    }
  });

  it("hears nothing more once closed", async () => {
    const here = openWindow(true);
    const there = openWindow(true);
    const last = openWindow(true);
    there.basemap.close();
    here.basemap.set(false);
    await vi.waitFor(() => expect(last.basemap.isOn()).toBe(false));
    expect(there.basemap.isOn()).toBe(true);
  });

  it("tells the other windows on the channel itself, and only of off", async () => {
    const { basemap } = openWindow(true);
    const heard: unknown[] = [];
    const otherWindow = new BroadcastChannel("glyph.core.maps:basemap");
    otherWindow.onmessage = (event) => heard.push(event.data);
    try {
      basemap.set(true);
      basemap.set(false);
      await vi.waitFor(() => expect(heard).toEqual([false]));
    } finally {
      otherWindow.close();
    }
  });

  it("keeps every open setting hearing off when one of them, whichever, gives up its share", async () => {
    // A reload, or a load a newer one overtook, deactivates an instance of
    // the plugin without saying which.
    const first = openWindow(true);
    const second = openWindow(true);
    releaseBasemapShare();
    const otherWindow = new BroadcastChannel("glyph.core.maps:basemap");
    try {
      otherWindow.postMessage(false);
      await vi.waitFor(() => expect(first.basemap.isOn()).toBe(false));
      expect(second.basemap.isOn()).toBe(false);
      // Its own off still reaches the others, on a channel that is still open.
      second.basemap.set(true);
      expect(() => second.basemap.set(false)).not.toThrow();
    } finally {
      otherWindow.close();
      // The share given up above was one of these two.
      first.basemap.close();
      opened.splice(0);
    }
  });

  it("closes the channel with the last setting, and opens it again for the next", async () => {
    const first = openWindow(true);
    first.basemap.close();
    first.basemap.close();
    const second = openWindow(true);
    const otherWindow = new BroadcastChannel("glyph.core.maps:basemap");
    try {
      otherWindow.postMessage(false);
      await vi.waitFor(() => expect(second.basemap.isOn()).toBe(false));
      expect(first.basemap.isOn()).toBe(true);
    } finally {
      otherWindow.close();
    }
  });

  it("still works in a webview whose windows cannot talk", () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    const { basemap, values } = openWindow();
    basemap.set(true);
    expect(basemap.isOn()).toBe(true);
    expect(values.basemap).toBe(true);
    expect(() => basemap.close()).not.toThrow();
  });
});
