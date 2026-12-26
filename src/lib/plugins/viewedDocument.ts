import type { ViewedDocument } from "./types";

export type ViewedMode = ReturnType<ViewedDocument["getMode"]>;

interface ViewedState {
  text: string;
  mode: ViewedMode;
  /** Takes an edit; absent for a read-only view. */
  onCommit?: (text: string) => boolean;
}

/** The host's side of a document handed to a plugin's view. */
export interface ViewedDocumentHandle {
  document: ViewedDocument;
  setText: (text: string) => void;
  setMode: (mode: ViewedMode) => void;
  /** Refuse every later commit. */
  close: () => void;
}

function createListeners() {
  const listeners = new Set<() => void>();
  return {
    add(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify() {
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

export function createViewedDocument(path: string, initial: ViewedState): ViewedDocumentHandle {
  let { text, mode } = initial;
  let closed = false;
  const textListeners = createListeners();
  const modeListeners = createListeners();
  return {
    document: {
      path,
      getText: () => text,
      onChange: textListeners.add,
      getMode: () => mode,
      onModeChange: modeListeners.add,
      commit(next) {
        if (!initial.onCommit) throw new Error("only an editable document view can commit");
        if (typeof next !== "string") throw new Error("a commit takes the document's text");
        if (closed) return false;
        if (!initial.onCommit(next)) return false;
        // At once, so a second commit made before the app redraws builds on this one.
        text = next;
        return true;
      },
    },
    setText(next) {
      if (next === text) return;
      text = next;
      textListeners.notify();
    },
    setMode(next) {
      if (next === mode) return;
      mode = next;
      modeListeners.notify();
    },
    close() {
      closed = true;
    },
  };
}
