import { InfoIcon } from "@/components/icons/InfoIcon";
import { WarningIcon } from "@/components/icons/WarningIcon";

export interface PluginToast {
  id: number;
  message: string;
  /** A failure carries the warning icon in the error color; anything else the info one. */
  tone?: "error";
}

/**
 * Transient notifications raised by plugins via `ctx.notify`. Stacked
 * bottom-center; each toast is added and auto-expired by PluginsProvider.
 */
export function PluginToasts({ toasts }: { toasts: readonly PluginToast[] }) {
  if (toasts.length === 0) return null;
  return (
    // z-[200] clears the modal backdrop (z-index 100 in settings.css): installs are
    // driven from the Settings Plugins tab, and under its scrim the toast reads as a black smear.
    // Sitting above the modal means it must not swallow the clicks meant for it.
    // A tall stack loses its oldest at the title row, where the window's buttons are; the
    // padding is room for the shadows inside that clip.
    <div className="fixed bottom-0 pt-6 pb-4 left-1/2 -translate-x-1/2 z-[200] flex flex-col items-center justify-end gap-2 max-h-[calc(100vh-var(--glyph-title-row,0px))] overflow-y-clip [&>*]:shrink-0 pointer-events-none">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          aria-live="polite"
          className="glyph-toast select-none"
          data-tone={toast.tone}
        >
          <span className="glyph-toast-icon">
            {toast.tone === "error" ? <WarningIcon /> : <InfoIcon />}
          </span>
          <span className="min-w-0 wrap-break-word">{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
