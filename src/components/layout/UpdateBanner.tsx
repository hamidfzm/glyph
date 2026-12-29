import { openUrl } from "@tauri-apps/plugin-opener";
import { Trans, useTranslation } from "react-i18next";
import { DownloadIcon } from "@/components/icons/DownloadIcon";
import {
  BANNER_PRIMARY_BUTTON_CLASS,
  BANNER_TEXT_BUTTON_CLASS,
} from "@/components/layout/bannerStyles";
import type { AvailableUpdate } from "@/lib/updateCheck";
import { Banner } from "./Banner";
import { CopyUpdateCommandButton } from "./CopyUpdateCommandButton";

interface UpdateBannerProps {
  update: AvailableUpdate | null;
  onDismiss: () => void;
}

/**
 * Shown when the channel Glyph was installed from has a newer version. Glyph
 * never updates itself: a package manager's copy gets the command to run and
 * that manager's page, a downloaded one gets the release page. The close button
 * hides it for the session.
 */
export function UpdateBanner({ update, onDismiss }: UpdateBannerProps) {
  const { t } = useTranslation("common");
  if (!update) return null;
  const { url, manager } = update.channel;

  return (
    <Banner
      icon={<DownloadIcon />}
      dismissLabel={t("updateBanner.dismiss")}
      onDismiss={onDismiss}
      actions={
        <>
          {manager && (
            <CopyUpdateCommandButton
              command={manager.command}
              className={BANNER_PRIMARY_BUTTON_CLASS}
            />
          )}
          <button
            type="button"
            className={manager ? BANNER_TEXT_BUTTON_CLASS : BANNER_PRIMARY_BUTTON_CLASS}
            onClick={() => void openUrl(url)}
          >
            {manager ? t("updateBanner.openPackagePage") : t("updateBanner.download")}
          </button>
        </>
      }
    >
      <Trans
        i18nKey={manager ? "updateBanner.availableFrom" : "updateBanner.available"}
        ns="common"
        values={{ version: update.latestVersion, channel: manager?.name }}
        components={{ strong: <span className="font-semibold" /> }}
      />{" "}
      <span className="text-[var(--color-text-secondary)]">
        {t("updateBanner.currentVersion", { version: update.currentVersion })}
      </span>
    </Banner>
  );
}
