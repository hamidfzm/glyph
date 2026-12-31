import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSettings } from "@/hooks/useSettings";
import { checkForUpdate, type UpdateResult } from "@/lib/updateCheck";
import { AvailableUpdateRow } from "./AvailableUpdateRow";
import { Toggle } from "./Toggle";

// Outcome of a manual "Check Now": idle before the first click, then the
// resolved state of the most recent check.
type ManualStatus = { status: "idle" } | { status: "checking" } | UpdateResult;

export function UpdatesSection() {
  const { t } = useTranslation("settings");
  const { settings, updateSettings } = useSettings();
  const { behavior } = settings;
  const [check, setCheck] = useState<ManualStatus>({ status: "idle" });

  const handleCheck = useCallback(async () => {
    setCheck({ status: "checking" });
    setCheck(await checkForUpdate());
  }, []);

  return (
    <div className="settings-section">
      <div className="settings-section-title">{t("updates.title")}</div>
      <div className="settings-row">
        <div>
          <span className="settings-label">{t("updates.check.label")}</span>
          <div className="settings-description">{t("updates.check.description")}</div>
        </div>
        <Toggle
          checked={behavior.checkForUpdates}
          onChange={(v) => updateSettings("behavior.checkForUpdates", v)}
          label={t("updates.check.label")}
        />
      </div>

      <button
        type="button"
        className="settings-reset-btn"
        style={{ marginTop: 8 }}
        onClick={handleCheck}
        disabled={check.status === "checking"}
      >
        {check.status === "checking" ? t("updates.checking") : t("updates.checkNow")}
      </button>

      {check.status === "current" && (
        <div className="settings-description" style={{ marginTop: 8 }}>
          {check.channel.manager
            ? t("updates.currentFrom", { channel: check.channel.manager.name })
            : t("updates.current")}
        </div>
      )}
      {check.status === "error" && (
        <div className="settings-description" style={{ marginTop: 8 }}>
          {t("updates.error")}
        </div>
      )}
      {check.status === "available" && <AvailableUpdateRow update={check} />}
    </div>
  );
}
