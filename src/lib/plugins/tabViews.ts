import { contributionKey } from "./contributionKey";
import type { TabViewEntry } from "./types";

type TabOpener = (viewKey: string) => void;

// Set by usePluginAppBridge: tabs belong to the tabs context, which the plain
// modules building the plugin context cannot reach.
let tabOpener: TabOpener | null = null;

export function setPluginTabOpener(next: TabOpener | null): void {
  tabOpener = next;
}

/** Open the tab of the view registered under `viewKey`, or switch to it. */
export function openPluginTabView(viewKey: string): void {
  tabOpener?.(viewKey);
}

/**
 * The view registered under `key`. The newest wins: a plugin being reloaded
 * registers its new view before the old one leaves.
 */
export function findTabView(views: readonly TabViewEntry[], key: string): TabViewEntry | undefined {
  return views.filter((view) => contributionKey(view) === key).pop();
}

/** A view's title runs while the tab bar renders, so a throw stops here. */
export function tabViewTitle(view: TabViewEntry): string {
  try {
    return String(view.title());
  } catch (err) {
    console.error(`Plugin tab view ${contributionKey(view)} threw in title():`, err);
    return view.id;
  }
}
