import { openUrl } from "@tauri-apps/plugin-opener";
import { Trans, useTranslation } from "react-i18next";
import { DownloadIcon } from "@/components/icons/DownloadIcon";
import { BANNER_PRIMARY_BUTTON_CLASS } from "@/components/layout/bannerStyles";
import type { AvailableUpdate } from "@/lib/updateCheck";
import { Banner } from "./Banner";

interface UpdateBannerProps {
  update: AvailableUpdate | null;
  onDismiss: () => void;
}

/**
 * Shown when a newer release is available. "Download" opens the release page in
 * the browser (the app is distributed through package managers, so we never
 * self-update); the close button hides it for the session.
 */
export function UpdateBanner({ update, onDismiss }: UpdateBannerProps) {
  const { t } = useTranslation("common");
  if (!update) return null;

  return (
    <Banner
      icon={<DownloadIcon />}
      dismissLabel={t("updateBanner.dismiss")}
      onDismiss={onDismiss}
      actions={
        <button
          type="button"
          className={BANNER_PRIMARY_BUTTON_CLASS}
          onClick={() => void openUrl(update.url)}
        >
          {t("updateBanner.download")}
        </button>
      }
    >
      <Trans
        i18nKey="updateBanner.available"
        ns="common"
        values={{ version: update.latestVersion }}
        components={{ strong: <span className="font-semibold" /> }}
      />{" "}
      <span className="text-[var(--color-text-secondary)]">
        {t("updateBanner.currentVersion", { version: update.currentVersion })}
      </span>
    </Banner>
  );
}
