import { useTranslation } from "react-i18next";
import { FileTextIcon } from "@/components/icons/FileTextIcon";
import {
  BANNER_PRIMARY_BUTTON_CLASS,
  BANNER_TEXT_BUTTON_CLASS,
} from "@/components/layout/bannerStyles";
import type { DefaultAppOutcome } from "@/lib/defaultApp";
import { Banner } from "./Banner";

interface DefaultAppBannerProps {
  /** What "Set as default" came back with when it set nothing; null while asking. */
  outcome: DefaultAppOutcome | null;
  busy: boolean;
  onSetDefault: () => void;
  onNotNow: () => void;
  onNever: () => void;
  onDismissOutcome: () => void;
}

/**
 * First-run nudge to make Glyph the default Markdown app. "Set as default"
 * triggers the platform registration; "Not now" and the close button dismiss
 * for now; "Never" stops it from returning. When the registration set nothing,
 * the question gives way to the same outcome line Settings shows, and only the
 * close button is left.
 */
export function DefaultAppBanner({
  outcome,
  busy,
  onSetDefault,
  onNotNow,
  onNever,
  onDismissOutcome,
}: DefaultAppBannerProps) {
  const { t } = useTranslation(["common", "settings"]);
  const asking = outcome === null;

  return (
    <Banner
      icon={<FileTextIcon />}
      dismissLabel={t("defaultAppBanner.dismiss")}
      onDismiss={asking ? onNotNow : onDismissOutcome}
      actions={
        asking && (
          <>
            <button
              type="button"
              className={BANNER_PRIMARY_BUTTON_CLASS}
              onClick={onSetDefault}
              disabled={busy}
            >
              {t("defaultAppBanner.setDefault")}
            </button>
            <button type="button" className={BANNER_TEXT_BUTTON_CLASS} onClick={onNotNow}>
              {t("defaultAppBanner.notNow")}
            </button>
            <button type="button" className={BANNER_TEXT_BUTTON_CLASS} onClick={onNever}>
              {t("defaultAppBanner.never")}
            </button>
          </>
        )
      }
    >
      {/* Present from the first render so the outcome is announced when it replaces the question. */}
      <span role="status">
        {asking
          ? t("defaultAppBanner.message")
          : t(`defaultApp.outcome.${outcome}`, { ns: "settings" })}
      </span>
    </Banner>
  );
}
