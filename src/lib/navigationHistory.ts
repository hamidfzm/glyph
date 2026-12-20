// Back/forward navigation history: a linear stack of places the reader has been
// plus a cursor into it. Pure data; `useNavigationHistory` owns the side
// effects (recording tab changes and heading jumps, performing the moves).

import { isPathInside } from "./paths";
import type { Tab } from "./tabs";

/** A place by `tabPathOf` its tab: a file, or a plugin tab of the workspace
 *  at `path`. Plugin tabs of one workspace share that path, so `view` tells
 *  them apart. */
export type NavigationLocation =
  | { kind: "file"; path: string; heading?: string; view?: undefined }
  | { kind: "plugin"; path: string; view: string; heading?: undefined };

export type NavigationEntry = NavigationLocation & {
  /** Scroll position the entry was left at, restored on a same-tab return. */
  scrollTop: number;
};

export interface NavigationHistory {
  entries: NavigationEntry[];
  /** Cursor into `entries`; -1 while empty. */
  index: number;
}

export const MAX_HISTORY = 100;

export function emptyHistory(): NavigationHistory {
  return { entries: [], index: -1 };
}

// An unsaved buffer has no disk copy to reopen, so it never enters the history.
export function locationOf(tab: Tab): NavigationLocation | null {
  if (tab.kind === "plugin") return { kind: "plugin", path: tab.root, view: tab.view };
  if (tab.file.virtual) return null;
  return { kind: "file", path: tab.file.path };
}

export function sameTab(a: NavigationLocation, b: NavigationLocation): boolean {
  return a.kind === b.kind && a.path === b.path && a.view === b.view;
}

function sameLocation(a: NavigationLocation, b: NavigationLocation): boolean {
  return sameTab(a, b) && a.heading === b.heading;
}

function stampCurrent(history: NavigationHistory, scrollTop: number): NavigationEntry[] {
  return history.entries.map((entry, i) => (i === history.index ? { ...entry, scrollTop } : entry));
}

/** Record `location` as the new current entry: a no-op when it already is the
 *  current entry, otherwise it drops any forward entries, remembers where the
 *  current entry was left (`leftAt`, when known), and trims the oldest past
 *  the cap. */
export function pushLocation(
  history: NavigationHistory,
  location: NavigationLocation,
  leftAt?: number,
): NavigationHistory {
  const current = history.entries[history.index];
  if (current && sameLocation(current, location)) return history;
  const entries = leftAt === undefined ? history.entries : stampCurrent(history, leftAt);
  const kept = entries.slice(0, history.index + 1);
  kept.push({ ...location, scrollTop: 0 });
  const trimmed = kept.length > MAX_HISTORY ? kept.slice(kept.length - MAX_HISTORY) : kept;
  return { entries: trimmed, index: trimmed.length - 1 };
}

export function stepBack(history: NavigationHistory, leftAt: number): NavigationHistory | null {
  if (history.index <= 0) return null;
  return { entries: stampCurrent(history, leftAt), index: history.index - 1 };
}

export function stepForward(history: NavigationHistory, leftAt: number): NavigationHistory | null {
  if (history.index >= history.entries.length - 1) return null;
  return { entries: stampCurrent(history, leftAt), index: history.index + 1 };
}

/** Forget the plugin tabs whose view is gone (its plugin was turned off):
 *  nothing can reopen them, so Back would stop on them for good. Two visits to
 *  one place with only such a view between them become one. The cursor stays on
 *  the nearest entry that is left. */
export function dropPluginViews(
  history: NavigationHistory,
  hasView: (view: string) => boolean,
): NavigationHistory {
  const entries: NavigationEntry[] = [];
  let index = 0;
  for (const [at, entry] of history.entries.entries()) {
    if (entry.kind === "plugin" && !hasView(entry.view)) continue;
    const previous = entries.at(-1);
    if (!previous || !sameLocation(previous, entry)) entries.push(entry);
    if (at <= history.index) index = entries.length - 1;
  }
  if (entries.length === history.entries.length) return history;
  return entries.length === 0 ? emptyHistory() : { entries, index };
}

/** Follow a rename or move: every file entry at or under `oldPath` now lives
 *  under `newPath`, so Back still finds it. */
export function repointPaths(
  history: NavigationHistory,
  oldPath: string,
  newPath: string,
): NavigationHistory {
  const entries = history.entries.map((entry) => {
    if (entry.kind !== "file" || !isPathInside(entry.path, oldPath)) return entry;
    return { ...entry, path: newPath + entry.path.slice(oldPath.length) };
  });
  return { entries, index: history.index };
}
