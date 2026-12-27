import { type ReactNode, useEffect, useId, useRef, useState } from "react";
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

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    /* c8 ignore next 2 -- both nodes exist whenever this effect runs */
    dialogRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => previous?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  // The trap keeps focus out of the part that scrolls, so the browser does not scroll it.
  useEffect(() => {
    const dialog = dialogRef.current as HTMLDivElement;
    const body = dialog.querySelector(".prompt-body") as Element;
    const handleDialogKey = (e: KeyboardEvent) => {
      // The Enter that raised the prompt may still be held, and must not answer it.
      if (e.key === "Enter" && e.repeat) e.preventDefault();
      if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      // On a button, Space presses it.
      if (e.key === " " && e.target !== dialog) return;
      const scrollTop = scrollTopAfterKey(e.key, body);
      if (scrollTop === null) return;
      e.preventDefault();
      body.scrollTop = scrollTop;
    };
    dialog.addEventListener("keydown", handleDialogKey);
    return () => dialog.removeEventListener("keydown", handleDialogKey);
  }, []);

  // The prompt blocks what the user asked for, so keyboard focus stays inside
  // it; the app behind the overlay must not be reachable to make further edits.
  // Only the buttons are visited, so the trap is a wrap-around.
  const trapTab = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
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
      onKeyDown={trapTab}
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
