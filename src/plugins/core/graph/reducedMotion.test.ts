import { afterEach, describe, expect, it } from "vitest";
import { restoreMatchMedia, stubMatchMedia } from "@/test/matchMedia";
import { prefersReducedMotion, REDUCED_MOTION_QUERY } from "./reducedMotion";

afterEach(restoreMatchMedia);

describe("prefersReducedMotion", () => {
  it("is true when the OS asks for less motion", () => {
    const media = stubMatchMedia(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(media.matchMedia).toHaveBeenCalledWith(REDUCED_MOTION_QUERY);
  });

  it("is false when the preference is off", () => {
    stubMatchMedia(false);
    expect(prefersReducedMotion()).toBe(false);
  });

  it("is false where matchMedia is unavailable", () => {
    (window as { matchMedia?: typeof window.matchMedia }).matchMedia = undefined;
    expect(prefersReducedMotion()).toBe(false);
  });
});
