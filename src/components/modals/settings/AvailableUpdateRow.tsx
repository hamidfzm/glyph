import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";
import { CopyUpdateCommandButton } from "@/components/layout/CopyUpdateCommandButton";
import type { AvailableUpdate } from "@/lib/updateCheck";

/** The newer version a manual check found, and how to get it. */
export function AvailableUpdateRow({ update }: { update: AvailableUpdate }) {
  const { t } = useTranslation("settings");
  const { url, manager } = update.channel;
  const version = update.latestVersion;

  return (
    <div className="settings-description" style={{ marginTop: 8 }}>
      {manager
        ? t("updates.availableFrom", { version, channel: manager.name })
        : t("updates.available", { version })}{" "}
      <button type="button" className="settings-link" onClick={() => void openUrl(url)}>
        {manager ? t("updates.openPackagePage") : t("updates.download")}
      </button>
      {manager && (
        <div style={{ marginTop: 4 }}>
          <code dir="ltr" className="select-text">
            {manager.command}
          </code>{" "}
          <CopyUpdateCommandButton command={manager.command} className="settings-link" />
        </div>
      )}
    </div>
  );
}
