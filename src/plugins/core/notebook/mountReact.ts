import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Disposer } from "@/lib/plugins/types";

/** Render `node` into a host mount element, in a React root of the plugin's own. */
export function mountReact(
  el: HTMLElement,
  node: ReactNode,
  registerCleanup: (cleanup: Disposer) => void,
): void {
  const root = createRoot(el);
  root.render(node);
  // Emptied rather than unmounted: cleanup runs inside the app's commit, where
  // React refuses a synchronous unmount. The root goes with its detached element.
  registerCleanup(() => root.render(null));
}
