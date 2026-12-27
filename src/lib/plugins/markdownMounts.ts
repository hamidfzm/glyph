import type { Disposer } from "./disposer";
import { createRegistry } from "./registry";

export interface MarkdownMount {
  el: HTMLElement;
  markdown: string;
  filePath?: string;
  onTaskToggle?: (line: number) => void;
}

/** A mount as it is drawn. The key names the element, so a remount updates the render in place. */
export interface KeyedMarkdownMount extends MarkdownMount {
  key: string;
}

// Drawn by MarkdownMounts, which sits where the app's contexts are: a plugin's
// own React root has none of them.
export const markdownMounts = createRegistry<KeyedMarkdownMount>();

const keys = new WeakMap<HTMLElement, string>();
const mounted = new WeakSet<HTMLElement>();
let nextKey = 0;

function keyFor(el: HTMLElement): string {
  const existing = keys.get(el);
  if (existing !== undefined) return existing;
  nextKey += 1;
  const key = String(nextKey);
  keys.set(el, key);
  return key;
}

/** Render markdown into an element. Throws for a malformed call or an element already in use. */
export function mountMarkdown(mount: MarkdownMount): Disposer {
  const { el, markdown, filePath, onTaskToggle } = mount;
  if (!(el instanceof HTMLElement)) throw new Error("markdown mounts into an HTML element");
  if (typeof markdown !== "string") throw new Error("the markdown to mount must be a string");
  if (filePath !== undefined && typeof filePath !== "string") {
    throw new Error("the filePath of mounted markdown must be a string");
  }
  if (onTaskToggle !== undefined && typeof onTaskToggle !== "function") {
    throw new Error("onTaskToggle of mounted markdown must be a function");
  }
  if (mounted.has(el)) throw new Error("the element already holds mounted markdown");
  mounted.add(el);
  const remove = markdownMounts.register({ ...mount, key: keyFor(el) });
  let active = true;
  return () => {
    // A second call must not release the element from a later mount.
    if (!active) return;
    active = false;
    mounted.delete(el);
    remove();
  };
}
