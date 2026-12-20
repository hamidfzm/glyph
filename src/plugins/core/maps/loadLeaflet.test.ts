import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLeafletLoader } from "./loadLeaflet";

const chunk = vi.hoisted(() => ({ fails: false }));
vi.mock("leaflet", () => ({
  get map() {
    return "map";
  },
}));
vi.mock("leaflet/dist/leaflet.css?inline", () => ({
  get default() {
    if (chunk.fails) throw new Error("chunk failed");
    return ".leaflet-pane {}";
  },
}));

beforeEach(() => {
  chunk.fails = false;
});

describe("createLeafletLoader", () => {
  it("adds the stylesheet once, however many maps ask", async () => {
    const addStyles = vi.fn();
    const load = createLeafletLoader(addStyles);
    const [first, second] = await Promise.all([load(), load()]);
    await load();
    expect(first).toBe(second);
    expect(addStyles).toHaveBeenCalledExactlyOnceWith(".leaflet-pane {}");
  });

  it("tries again after a failed load", async () => {
    const addStyles = vi.fn();
    const load = createLeafletLoader(addStyles);
    chunk.fails = true;
    await expect(load()).rejects.toThrow("chunk failed");
    chunk.fails = false;
    await expect(load()).resolves.toBeDefined();
    expect(addStyles).toHaveBeenCalledTimes(1);
  });
});
