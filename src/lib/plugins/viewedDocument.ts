import type { ViewedDocument } from "./types";

/** The document handed to a plugin's view, and the host's side of it. */
export function createViewedDocument(
  path: string,
  initialText: string,
): { document: ViewedDocument; setText: (text: string) => void } {
  let current = initialText;
  const listeners = new Set<() => void>();
  return {
    document: {
      path,
      getText: () => current,
      onChange(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    setText(text) {
      if (text === current) return;
      current = text;
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch (err) {
          console.error("A plugin document view threw in its change listener:", err);
        }
      }
    },
  };
}
