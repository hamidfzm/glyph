import { useTranslation } from "react-i18next";
import { InfoIcon } from "@/components/icons/InfoIcon";
import {
  BANNER_PRIMARY_BUTTON_CLASS,
  BANNER_TEXT_BUTTON_CLASS,
} from "@/components/layout/bannerStyles";
import { Banner } from "./Banner";

interface ErrorReportingBannerProps {
  onEnable: () => void;
  onDecline: () => void;
}

/**
 * First-run nudge to opt into crash reporting. "Enable" turns the setting on;
 * "No thanks" and the close button decline permanently.
 */
export function ErrorReportingBanner({ onEnable, onDecline }: ErrorReportingBannerProps) {
  const { t } = useTranslation("common");

  return (
    <Banner
      icon={<InfoIcon />}
      dismissLabel={t("errorReportingBanner.dismiss")}
      onDismiss={onDecline}
      actions={
        <>
          <button type="button" className={BANNER_PRIMARY_BUTTON_CLASS} onClick={onEnable}>
            {t("errorReportingBanner.enable")}
          </button>
          <button type="button" className={BANNER_TEXT_BUTTON_CLASS} onClick={onDecline}>
            {t("errorReportingBanner.noThanks")}
          </button>
        </>
      }
    >
      {t("errorReportingBanner.message")}
    </Banner>
  );
}
