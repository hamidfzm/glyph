import { describe, expect, it } from "vitest";
import { hiddenDisplayEnv } from "./hiddenDisplay";

describe("hiddenDisplayEnv", () => {
  // Under a Wayland session the window opened on the user's screen, not on xvfb (review of #1130).
  it("keeps the app off a Wayland desktop and on the X display", () => {
    const env = hiddenDisplayEnv({
      WAYLAND_DISPLAY: "wayland-0",
      GDK_BACKEND: "wayland",
      HOME: "/home/a",
    });
    expect(env).toEqual({
      HOME: "/home/a",
      GDK_BACKEND: "x11",
      WEBKIT_DISABLE_COMPOSITING_MODE: "1",
    });
  });
});
