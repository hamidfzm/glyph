import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A workspace notice as a translation key (in the `workspace` namespace) plus
 * interpolation values, rather than a resolved string — so the banner can
 * re-translate it live when the UI locale changes instead of freezing the
 * language it was opened in.
 */
export interface WorkspaceNotice {
  key: string;
  values?: Record<string, string>;
}

/** How long a transient notice stays up before auto-dismissing. */
const AUTO_DISMISS_MS = 6000;

/**
 * One-line notice surfacing a workspace event (see #262). There's no toast
 * system in the app, so this is the lightest surface: a single message that can
 * always be closed manually. A refusal (folder rejected) auto-dismisses after a
 * few seconds; a `persistent` warning (e.g. a folder opened despite sitting
 * inside a parent git repo) stays up until the user dismisses it. A passing
 * notice covers a persistent one and gives it back: a failed save must not be
 * lost to a file that did not open.
 */
export function useWorkspaceNotice() {
  const [persistent, setPersistent] = useState<WorkspaceNotice | null>(null);
  const [passing, setPassing] = useState<WorkspaceNotice | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearTimer();
    if (passing) setPassing(null);
    else setPersistent(null);
  }, [clearTimer, passing]);

  const show = useCallback(
    (next: WorkspaceNotice, options?: { persistent?: boolean }) => {
      clearTimer();
      setPassing(options?.persistent ? null : next);
      if (options?.persistent) setPersistent(next);
      else timerRef.current = setTimeout(() => setPassing(null), AUTO_DISMISS_MS);
    },
    [clearTimer],
  );

  // Clear any pending timer on unmount so it can't fire into a dead component.
  useEffect(() => clearTimer, [clearTimer]);

  return { notice: passing ?? persistent, show, dismiss };
}
