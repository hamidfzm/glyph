import { useCallback, useEffect, useRef, useState } from "react";

/** Copy `text` to the clipboard; `copied` stays true for 2s after it worked. */
export function useCopyText(text: string): { copied: boolean; copy: () => void } {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const copy = useCallback(() => {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {
        // Clipboard can reject when permission is denied; leave the button in
        // its idle state rather than surfacing an error for a copy affordance.
      });
  }, [text]);

  return { copied, copy };
}
