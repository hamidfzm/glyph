import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { dropHeldKey } from "@/lib/keyboard";

const AWAKE_MS = 2000;

/** The visible way out of focus mode. It shows on the way in, while the pointer
 *  moves and while it has the focus, and fades so the document is left alone. */
export function LeaveFocusButton({ onLeave }: { onLeave: () => void }) {
  const { t } = useTranslation("common");
  const [awake, setAwake] = useState(true);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const handlePointerMove = () => {
      setAwake(true);
      clearTimeout(timer);
      timer = setTimeout(() => setAwake(false), AWAKE_MS);
    };
    handlePointerMove();
    window.addEventListener("pointermove", handlePointerMove);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", handlePointerMove);
    };
  }, []);

  // Focus mode hides whatever had the focus unless it was in the document.
  // WebKitGTK keeps typing into a hidden field, so it lets go here, and gets the
  // focus back afterwards, if nothing else took it meanwhile. A layout effect
  // asks before the browser itself can drop the focus of what is now hidden.
  const previousRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const focused = document.activeElement as HTMLElement | null;
    if (!focused || focused === document.body) return;
    previousRef.current = focused;
    const isLaidOut = focused.getClientRects().length > 0;
    if (!isLaidOut || getComputedStyle(focused).visibility === "hidden") focused.blur();
  }, []);
  useEffect(
    () => () => {
      if (document.activeElement !== document.body || !previousRef.current) return;
      previousRef.current.focus();
      // The Enter that pressed this button would go on to send a chat draft.
      dropHeldKey();
    },
    [],
  );

  return (
    <button
      type="button"
      data-print-hide="true"
      data-awake={awake || undefined}
      className="glyph-leave-focus"
      onClick={onLeave}
    >
      {t("focusMode.leave")}
      <span className="glyph-leave-focus-key">Esc</span>
    </button>
  );
}
