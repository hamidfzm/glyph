import { openUrl } from "@tauri-apps/plugin-opener";
import { Trans, useTranslation } from "react-i18next";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { BANNER_PRIMARY_BUTTON_CLASS } from "@/components/layout/bannerStyles";
import type { AvailableUpdate } from "@/lib/updateCheck";
import { CopyUpdateCommandButton } from "./CopyUpdateCommandButton";

interface UpdateBannerProps {
  update: AvailableUpdate | null;
  onDismiss: () => void;
}

const PRIMARY_BUTTON = `shrink-0 whitespace-nowrap ${BANNER_PRIMARY_BUTTON_CLASS}`;
const SECONDARY_BUTTON =
  "shrink-0 whitespace-nowrap cursor-pointer rounded-[var(--glyph-radius-sm)] border border-[var(--color-border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--color-surface-secondary)]";

/**
 * Thin notification bar shown at the top of the app when the channel Glyph was
 * installed from has a newer version. Glyph never updates itself: a package
 * manager's copy gets the command to run and that manager's page, a downloaded
 * one gets the release page. The close button hides the bar for the session.
 */
export function UpdateBanner({ update, onDismiss }: UpdateBannerProps) {
  const { t } = useTranslation("common");
  if (!update) return null;
  const { url, manager } = update.channel;

  return (
    <div
      data-print-hide="true"
      className="flex items-center gap-3 px-4 py-2 border-b border-[var(--color-border)] border-s-4 border-s-[var(--color-accent)] bg-[var(--color-banner-bg)] text-sm text-[var(--color-text-primary)] select-none shrink-0"
    >
      <span className="me-auto">
        <Trans
          i18nKey={manager ? "updateBanner.availableFrom" : "updateBanner.available"}
          ns="common"
          values={{ version: update.latestVersion, channel: manager?.name }}
          components={{ strong: <span className="font-semibold" /> }}
        />
        <span className="text-[var(--color-text-secondary)]">
          {" "}
          {t("updateBanner.currentVersion", { version: update.currentVersion })}
        </span>
      </span>
      {manager && <CopyUpdateCommandButton command={manager.command} className={PRIMARY_BUTTON} />}
      <button
        type="button"
        className={manager ? SECONDARY_BUTTON : PRIMARY_BUTTON}
        onClick={() => void openUrl(url)}
      >
        {manager ? t("updateBanner.openPackagePage") : t("updateBanner.download")}
      </button>
      <button
        type="button"
        className="cursor-pointer text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
        onClick={onDismiss}
        aria-label={t("updateBanner.dismiss")}
      >
        <CloseIcon size={14} />
      </button>
    </div>
  );
}
