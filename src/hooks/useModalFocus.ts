import { type KeyboardEvent as ReactKeyboardEvent, useLayoutEffect, useRef } from "react";
import { useHeldFocus } from "@/hooks/useHeldFocus";
import { coverApp, isSettingsCovered } from "@/lib/appCover";
import { moveFocus } from "@/lib/takeFocus";

const CONTROLS = "a[href], button, input, select, textarea, summary, iframe, [tabindex]";

/** Where focus starts: the open section's button, or the dialog when it has no sections. */
function firstFocus(dialog: HTMLElement): HTMLElement {
  return dialog.querySelector<HTMLElement>('[aria-current="page"]') ?? dialog;
}

// Kept here, not looked for in the page: a document can carry a dialog's marks.
const openDialogs = new Set<HTMLElement>();

function isTopmost(dialog: HTMLElement): boolean {
  if (isSettingsCovered()) return false;
  return ![...openDialogs].some(
    (other) => dialog.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

/** Whether `target` is in the app the dialog covers, not in a popup drawn over both. */
function isCovered(target: EventTarget | null, dialog: HTMLElement): boolean {
  if (!(target instanceof Element) || target === document.body) return true;
  return !dialog.contains(target) && !!dialog.closest("body > *")?.contains(target);
}

/**
 * Keyboard focus for a dialog over the whole app: it takes focus on open, keeps
 * Tab and every key from the document it covers, closes on Escape, and hands
 * focus back. The element that takes `ref` and `onKeyDown` is the `aria-modal`
 * one, with `tabIndex={-1}` so a press beside its controls keeps focus inside.
 */
export function useModalFocus(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);

  // Before it takes focus, which the dialog under it would take back.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const uncover = coverApp("settings");
    openDialogs.add(dialog);
    return () => {
      uncover();
      openDialogs.delete(dialog);
    };
  }, [open]);

  // A prompt can open while this dialog's code is still loading, and is then on
  // top: it keeps the keyboard until it closes.
  const takeKeyboard = useHeldFocus(open, () =>
    ref.current && isTopmost(ref.current) ? firstFocus(ref.current) : null,
  );

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    // Focus can still land outside: a focused button that goes away leaves it
    // on <body>, an editor may focus itself once it has loaded, and a prompt
    // this dialog opened under hands focus to what is behind both.
    const handleStray = (e: KeyboardEvent | FocusEvent) => {
      if (!isTopmost(dialog) || !isCovered(e.target, dialog)) return;
      if (!(e instanceof KeyboardEvent)) {
        takeKeyboard();
        return;
      }
      moveFocus(firstFocus(dialog));
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleStray, true);
    window.addEventListener("focusin", handleStray);
    return () => {
      window.removeEventListener("keydown", handleStray, true);
      window.removeEventListener("focusin", handleStray);
    };
  }, [open, onClose, takeKeyboard]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // The app's shortcuts listen on the document; undo there edits the file.
    e.stopPropagation();
    if (e.key === "Escape") onClose();
    if (e.key !== "Tab" || e.defaultPrevented) return;
    const dialog = e.currentTarget;
    const stops = Array.from(dialog.querySelectorAll<HTMLElement>(CONTROLS)).filter(
      (el) => el.tabIndex >= 0 && !el.matches(":disabled"),
    );
    const active = document.activeElement;
    const leaves = e.shiftKey ? active === stops[0] || active === dialog : active === stops.at(-1);
    if (!leaves) return;
    e.preventDefault();
    stops.at(e.shiftKey ? -1 : 0)?.focus();
  };

  return { ref, onKeyDown };
}
