import { openUrl } from "@tauri-apps/plugin-opener";
import { Trans, useTranslation } from "react-i18next";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { BANNER_PRIMARY_BUTTON_CLASS } from "@/components/layout/bannerStyles";
import type { AvailableUpdate } from "@/lib/updateCheck";

interface UpdateBannerProps {
  update: AvailableUpdate | null;
  onDismiss: () => void;
}

/**
 * Thin notification bar shown at the top of the app when a newer release is
 * available. "Download" opens the release page in the browser (the app is
 * distributed through package managers, so we never self-update); the close
 * button hides it for the session.
 */
export function UpdateBanner({ update, onDismiss }: UpdateBannerProps) {
  const { t } = useTranslation("common");
  if (!update) return null;

  return (
    <div
      data-print-hide="true"
      className="flex items-center gap-3 px-4 py-2 border-b border-[var(--color-border)] border-s-4 border-s-[var(--color-accent)] bg-[var(--color-banner-bg)] text-sm text-[var(--color-text-primary)] select-none shrink-0"
    >
      <span>
        <Trans
          i18nKey="updateBanner.available"
          ns="common"
          values={{ version: update.latestVersion }}
          components={{ strong: <span className="font-semibold" /> }}
        />
        <span className="text-[var(--color-text-secondary)]">
          {" "}
          {t("updateBanner.currentVersion", { version: update.currentVersion })}
        </span>
      </span>
      <button
        type="button"
        className={`ms-auto ${BANNER_PRIMARY_BUTTON_CLASS}`}
        onClick={() => void openUrl(update.url)}
      >
        {t("updateBanner.download")}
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
