// Module-level store of graph view state, keyed by workspace root. The app
// mounts the graph only while its tab is in front, so switching to a document
// tab unmounts the whole view; without shared state the camera, the auto-fit
// flag, the focused node and the settled layout would all be reset on every
// return. The plugin prunes it to the open workspace, so it holds one entry at
// most. Session-only: nothing reaches disk.

import type { Camera } from "./graphCanvas";
import type { NodePosition } from "./graphSimulation";

export interface GraphViewState {
  camera: Camera;
  /** False once the user has taken the camera by hand. */
  autoFit: boolean;
  focusedId: string | null;
  positions: ReadonlyMap<string, NodePosition>;
}

const states = new Map<string, Partial<GraphViewState>>();

export function loadGraphView(key: string): Partial<GraphViewState> | undefined {
  return states.get(key);
}

/** Merge a slice in, so the simulation and the view can write independently. */
export function saveGraphView(key: string, patch: Partial<GraphViewState>): void {
  states.set(key, { ...states.get(key), ...patch });
}

/** Drop every entry whose workspace is not in `keep`. */
export function pruneGraphViews(keep: ReadonlySet<string>): void {
  for (const key of states.keys()) {
    if (!keep.has(key)) states.delete(key);
  }
}

/** Test seam: drop a single entry without reconciling the whole store. */
export function clearGraphView(key: string): void {
  states.delete(key);
}
