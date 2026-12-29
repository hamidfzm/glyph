import { useTranslation } from "react-i18next";
import { useSettings } from "@/hooks/useSettings";
import { DefaultAppSection } from "./DefaultAppSection";
import { Toggle } from "./Toggle";
import { UpdatesSection } from "./UpdatesSection";

export function BehaviorTab() {
  const { t } = useTranslation("settings");
  const { settings, updateSettings } = useSettings();
  const { behavior } = settings;

  return (
    <>
      <div className="settings-section">
        <div className="settings-section-title">{t("behavior.fileHandling.title")}</div>
        <div className="settings-row">
          <div>
            <span className="settings-label">{t("behavior.autoReload.label")}</span>
            <div className="settings-description">{t("behavior.autoReload.description")}</div>
          </div>
          <Toggle
            checked={behavior.autoReload}
            onChange={(v) => updateSettings("behavior.autoReload", v)}
            label={t("behavior.autoReload.label")}
          />
        </div>

        <div className="settings-row">
          <div>
            <span className="settings-label">{t("behavior.autoSave.label")}</span>
            <div className="settings-description">{t("behavior.autoSave.description")}</div>
          </div>
          <Toggle
            checked={behavior.autoSave}
            onChange={(v) => updateSettings("behavior.autoSave", v)}
            label={t("behavior.autoSave.label")}
          />
        </div>

        <div className="settings-row">
          <div>
            <span className="settings-label">{t("behavior.reopenLastFile.label")}</span>
            <div className="settings-description">{t("behavior.reopenLastFile.description")}</div>
          </div>
          <Toggle
            checked={behavior.reopenLastFile}
            onChange={(v) => updateSettings("behavior.reopenLastFile", v)}
            label={t("behavior.reopenLastFile.label")}
          />
        </div>

        <div className="settings-row">
          <div>
            <span className="settings-label">{t("behavior.confirmExternalLinks.label")}</span>
            <div className="settings-description">
              {t("behavior.confirmExternalLinks.description")}
            </div>
          </div>
          <Toggle
            checked={behavior.confirmExternalLinks}
            onChange={(v) => updateSettings("behavior.confirmExternalLinks", v)}
            label={t("behavior.confirmExternalLinks.label")}
          />
        </div>
      </div>

      <DefaultAppSection />

      <UpdatesSection />

      {(["recentWorkspaces", "recentFiles"] as const).map(
        (list) =>
          behavior[list].length > 0 && (
            <div key={list} className="settings-section">
              <div className="settings-section-title">{t(`behavior.${list}.title`)}</div>
              {behavior[list].map((path) => (
                <div key={path} className="settings-path">
                  <bdi>{path}</bdi>
                </div>
              ))}
              <button
                type="button"
                className="settings-reset-btn"
                style={{ marginTop: 8 }}
                onClick={() => updateSettings(`behavior.${list}`, [])}
              >
                {t(`behavior.${list}.clear`)}
              </button>
            </div>
          ),
      )}
    </>
  );
}
