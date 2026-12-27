import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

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
  // focus back afterwards, if nothing else took it meanwhile.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    if (previous?.getClientRects().length === 0) previous.blur();
    return () => {
      if (document.activeElement === document.body) previous?.focus();
    };
  }, []);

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
