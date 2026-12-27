/**
 * Whether Settings, Workspace Settings or a prompt covers the app, the palette
 * included. One that is animating out sits in an inert wrapper, and covers nothing.
 */
export function isCoveredByDialog(): boolean {
  return document.querySelector(":not([inert]) > .settings-overlay") !== null;
}
