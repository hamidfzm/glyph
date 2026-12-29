import type { Store } from "@tauri-apps/plugin-store";
import { type Dispatch, type RefObject, type SetStateAction, useEffect } from "react";
import type { Settings } from "@/lib/settings";
import { SETTINGS_STORE_KEY, settingsFromStored } from "@/lib/settingsWrite";
import { subscribeReady } from "@/lib/tauriEvent";

/** What the store plugin sends every window when a key changes. */
interface StoreChange {
  resourceId: number | null;
  key: string;
  value: Partial<Settings> | null;
}

interface Options {
  loaded: boolean;
  storeRef: RefObject<Store | null>;
  /** Paths this window changed that are not written yet. */
  changedPathsRef: RefObject<Set<string>>;
  setSettings: Dispatch<SetStateAction<Settings>>;
}

type RecentLists = Pick<Settings["behavior"], "recentFiles" | "recentWorkspaces">;
const LISTS = ["recentFiles", "recentWorkspaces"] as const;

/**
 * Follow the recent files and workspaces another window writes. Opening
 * something rewrites its whole list, so a window with an old copy would bring
 * back entries the user cleared, and the backend grants those at launch.
 */
export function useRecentListsReload({
  loaded,
  storeRef,
  changedPathsRef,
  setSettings,
}: Options): void {
  useEffect(() => {
    if (!loaded) return;
    let followed = false;
    const follow = (stored: Partial<Settings> | null | undefined) => {
      followed = true;
      const { behavior } = settingsFromStored(stored);
      setSettings((prev) => {
        const next: Partial<RecentLists> = {};
        for (const list of LISTS) {
          // Not merged: when two windows change a list within the half second
          // a write waits, the later write wins.
          if (changedPathsRef.current.has(`behavior.${list}`)) continue;
          if (isSameList(behavior[list], prev.behavior[list])) continue;
          next[list] = behavior[list];
        }
        if (Object.keys(next).length === 0) return prev;
        return { ...prev, behavior: { ...prev.behavior, ...next } };
      });
    };
    const { ready, unsubscribe } = subscribeReady<StoreChange>("store://change", ({ payload }) => {
      if (payload.key !== SETTINGS_STORE_KEY || payload.resourceId !== storeRef.current?.rid) {
        return;
      }
      follow(payload.value);
    });
    // A write between this window's load and the listener attaching sent no event here.
    ready
      .then(() => storeRef.current?.get<Partial<Settings>>(SETTINGS_STORE_KEY))
      .then((stored) => {
        if (stored && !followed) follow(stored);
      })
      .catch((err) => console.error("Failed to reload the recent lists:", err));
    return unsubscribe;
  }, [loaded, storeRef, changedPathsRef, setSettings]);
}

function isSameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((path, i) => path === b[i]);
}
