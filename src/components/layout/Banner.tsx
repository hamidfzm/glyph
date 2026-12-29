import type { ReactNode } from "react";
import { CloseIcon } from "@/components/icons/CloseIcon";

interface BannerProps {
  icon: ReactNode;
  /** The message. */
  children: ReactNode;
  /** Buttons between the message and the close button. */
  actions?: ReactNode;
  dismissLabel: string;
  onDismiss: () => void;
  /** Something went wrong or needs care: it is announced, it takes the warning
   *  color, and focus mode leaves it on screen. */
  isWarning?: boolean;
}

/** One notice over the document: a tinted strip with an icon, a message and what to do about it. */
export function Banner({
  icon,
  children,
  actions,
  dismissLabel,
  onDismiss,
  isWarning = false,
}: BannerProps) {
  return (
    <div
      data-print-hide="true"
      data-warning={isWarning || undefined}
      role={isWarning ? "status" : undefined}
      className="app-banner flex items-center gap-3 px-5 py-2 border-b border-[var(--color-surface)] bg-[var(--color-banner-bg)] text-[length:var(--glyph-text-base)] text-[var(--color-text-primary)] select-none shrink-0"
    >
      <span
        className={`flex shrink-0 ${isWarning ? "text-[var(--color-alert-warning)]" : "text-[var(--color-accent)]"}`}
      >
        {icon}
      </span>
      {/* The actions drop below the message where the two do not fit side by side. */}
      <div className="flex flex-1 min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="flex-[1_1_16rem] min-w-0">{children}</div>
        {actions && <div className="flex flex-wrap items-center gap-1">{actions}</div>}
      </div>
      <button
        type="button"
        className="pressable flex shrink-0 cursor-pointer p-1 rounded-[var(--glyph-radius-sm)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--glyph-hover)]"
        onClick={onDismiss}
        aria-label={dismissLabel}
        data-tip={dismissLabel}
      >
        <CloseIcon size={14} />
      </button>
    </div>
  );
}
