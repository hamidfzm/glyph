import { useTranslation } from "react-i18next";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { BANNER_PRIMARY_BUTTON_CLASS } from "@/components/layout/bannerStyles";

interface ErrorReportingBannerProps {
  onEnable: () => void;
  onDecline: () => void;
}

/**
 * First-run nudge to opt into crash reporting. "Enable" turns the setting on;
 * "No thanks" and the close button decline permanently. Mirrors
 * {@link DefaultAppBanner}.
 */
export function ErrorReportingBanner({ onEnable, onDecline }: ErrorReportingBannerProps) {
  const { t } = useTranslation("common");

  return (
    <div
      data-print-hide="true"
      className="flex items-center gap-3 px-4 py-2 border-b border-[var(--color-border)] border-s-4 border-s-[var(--color-accent)] bg-[var(--color-banner-bg)] text-sm text-[var(--color-text-primary)] select-none shrink-0"
    >
      <span>{t("errorReportingBanner.message")}</span>
      <button type="button" className={`ms-auto ${BANNER_PRIMARY_BUTTON_CLASS}`} onClick={onEnable}>
        {t("errorReportingBanner.enable")}
      </button>
      <button
        type="button"
        className="cursor-pointer text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
        onClick={onDecline}
      >
        {t("errorReportingBanner.noThanks")}
      </button>
      <button
        type="button"
        className="cursor-pointer text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
        onClick={onDecline}
        aria-label={t("errorReportingBanner.dismiss")}
      >
        <CloseIcon size={14} />
      </button>
    </div>
  );
}
