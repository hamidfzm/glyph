import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useHeldFocus } from "@/hooks/useHeldFocus";
import { coverApp } from "@/lib/appCover";
import { startedFromKeyboard } from "@/lib/inputModality";
import { scrollTopAfterKey } from "@/lib/scrollKeys";

interface PromptModalProps {
  title: string;
  message?: string;
  /** Ids of the children that describe the prompt, when `message` does not. */
  describedBy?: string;
  onCancel: () => void;
  /** Footer buttons; the one marked `data-autofocus` takes focus on open. */
  actions: ReactNode;
  children: ReactNode;
}

/**
 * The frame of a blocking prompt: it takes focus, keeps Tab inside, scrolls by
 * keyboard, hands focus back when it closes, and cancels on Escape.
 */
export function PromptModal({
  title,
  message,
  describedBy,
  onCancel,
  actions,
  children,
}: PromptModalProps) {
  const titleId = useId();
  const messageId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [instant] = useState(startedFromKeyboard);

  useLayoutEffect(() => coverApp("above"), []);
  useHeldFocus(true, () => dialogRef.current?.querySelector<HTMLElement>("[data-autofocus]"));

  // Captured: the dialog keeps its own keys from the window.
  useEffect(() => {
    const handleEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [onCancel]);

  // The trap keeps focus out of the part that scrolls, so the browser does not scroll it.
  const scrollBody = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    // On a button, Space presses it.
    if (e.key === " " && e.target !== e.currentTarget) return;
    const body = e.currentTarget.querySelector(".prompt-body") as Element;
    const scrollTop = scrollTopAfterKey(e.key, body);
    if (scrollTop === null) return;
    e.preventDefault();
    body.scrollTop = scrollTop;
  };

  // The prompt blocks what the user asked for, so the keyboard stays inside it:
  // the app behind the overlay must not be reachable to make further edits, and
  // its shortcuts, undo among them, listen on the document. Only the buttons
  // are visited, so the trap is a wrap-around.
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    // The Enter that raised the prompt may still be held, and must not answer it.
    if (e.key === "Enter" && e.repeat) e.preventDefault();
    if (e.key !== "Tab") return scrollBody(e);
    const buttons = Array.from(e.currentTarget.querySelectorAll("button"));
    e.preventDefault();
    // -1 after a click outside the buttons, which focuses the dialog.
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.shiftKey ? Math.max(current, 0) - 1 : current + 1;
    buttons[(next + buttons.length) % buttons.length].focus();
  };

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="settings-overlay prompt-overlay"
      data-instant={instant || undefined}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={describedBy ?? messageId}
      onKeyDown={handleKeyDown}
    >
      <div className="settings-modal prompt-modal">
        <div className="settings-header">
          <h2 id={titleId}>{title}</h2>
        </div>
        <div className="prompt-body">
          {message && <p id={messageId}>{message}</p>}
          {children}
        </div>
        <div className="settings-footer prompt-footer">{actions}</div>
      </div>
    </div>
  );
}
