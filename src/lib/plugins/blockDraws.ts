import type { Disposer } from "./disposer";

/** Draws a mounted fenced block again, into another element. */
export type BlockDraw = (el: HTMLElement, registerCleanup: (cleanup: Disposer) => void) => void;

// Keyed by the element the block's renderer draws into, and module-level, so an
// export (a plain module) can draw a block again without the plugins context.
export const blockDraws = new WeakMap<Element, BlockDraw>();
