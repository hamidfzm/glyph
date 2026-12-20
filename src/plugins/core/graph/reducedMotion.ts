// The same query as the app's reducedMotion module, which a core plugin cannot
// import.
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Whether the OS asks for less motion right now; false where it cannot be asked. */
export function prefersReducedMotion(): boolean {
  const canAsk = typeof window !== "undefined" && Boolean(window.matchMedia);
  return canAsk && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}
