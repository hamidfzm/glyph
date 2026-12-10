/**
 * `env` for a process that must open its window on the hidden X display and
 * nowhere else. GTK prefers Wayland when WAYLAND_DISPLAY is set, so in a
 * desktop session it would ignore xvfb's DISPLAY and open on the user's screen.
 */
export function hiddenDisplayEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { WAYLAND_DISPLAY: _wayland, ...rest } = env;
  return { ...rest, GDK_BACKEND: "x11", WEBKIT_DISABLE_COMPOSITING_MODE: "1" };
}
