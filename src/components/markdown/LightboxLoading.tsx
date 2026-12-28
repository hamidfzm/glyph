import { useEffect, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { coverApp } from "@/lib/appCover";

interface LightboxLoadingProps {
  onClose: () => void;
}

/** Stands in for the lightbox while its code loads. Unseen, but already the open
 *  dialog: Delete and presses stay off a canvas behind it, and Escape closes it. */
export function LightboxLoading({ onClose }: LightboxLoadingProps) {
  const { t } = useTranslation("common");
  useLayoutEffect(() => coverApp("above"), []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("lightbox.viewer")}
      className="fixed inset-0 z-[200]"
      data-print-hide="true"
      // React bubbles a portal's events to the canvas card that rendered it.
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    />,
    document.body,
  );
}
