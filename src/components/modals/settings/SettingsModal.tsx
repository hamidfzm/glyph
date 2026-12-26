import { type ComponentType, useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { HashIcon } from "@/components/icons/HashIcon";
import { KeyboardIcon } from "@/components/icons/KeyboardIcon";
import { PaletteIcon } from "@/components/icons/PaletteIcon";
import { PencilIcon } from "@/components/icons/PencilIcon";
import { PrinterIcon } from "@/components/icons/PrinterIcon";
import { PuzzleIcon } from "@/components/icons/PuzzleIcon";
import { ShieldIcon } from "@/components/icons/ShieldIcon";
import { SidebarIcon } from "@/components/icons/SidebarIcon";
import { SlidersIcon } from "@/components/icons/SlidersIcon";
import { SparkleIcon } from "@/components/icons/SparkleIcon";
import { SyncIcon } from "@/components/icons/SyncIcon";
import { PluginsTab } from "@/components/plugins/PluginsTab";
import { useSettings } from "@/hooks/useSettings";
import { isMobilePlatform } from "@/lib/platform";
import { AITab } from "./AITab";
import { AppearanceTab } from "./AppearanceTab";
import { BehaviorTab } from "./BehaviorTab";
import { EditorTab } from "./EditorTab";
import { HotkeysTab } from "./HotkeysTab";
import { LayoutTab } from "./LayoutTab";
import { MarkdownTab } from "./MarkdownTab";
import { PrintTab } from "./PrintTab";
import { PrivacyTab } from "./PrivacyTab";
import { SettingsSyncTab } from "./SettingsSyncTab";

export type SettingsTabId =
  | "appearance"
  | "layout"
  | "behavior"
  | "markdown"
  | "editor"
  | "hotkeys"
  | "ai"
  | "print"
  | "privacy"
  | "plugins"
  | "sync";

const TABS: { id: SettingsTabId; Icon: ComponentType; groupStart?: true }[] = [
  { id: "appearance", Icon: PaletteIcon },
  { id: "layout", Icon: SidebarIcon },
  { id: "behavior", Icon: SlidersIcon },
  { id: "hotkeys", Icon: KeyboardIcon },
  { id: "markdown", Icon: HashIcon, groupStart: true },
  { id: "editor", Icon: PencilIcon },
  { id: "print", Icon: PrinterIcon },
  { id: "ai", Icon: SparkleIcon, groupStart: true },
  { id: "plugins", Icon: PuzzleIcon },
  { id: "privacy", Icon: ShieldIcon, groupStart: true },
  { id: "sync", Icon: SyncIcon },
];

// On a phone the sections are a scrolling strip, and Settings can open on any of them.
const revealTab = (tab: HTMLButtonElement | null) =>
  tab?.scrollIntoView?.({ block: "nearest", inline: "nearest" });

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  tab: SettingsTabId;
  onTabChange: (tab: SettingsTabId) => void;
}

/** App-wide settings. The active tab is controlled by the opener so "Manage
 *  Plugins…" lands on the Plugins tab even while another tab is showing, and
 *  reopening Settings returns to the last tab. */
export function SettingsModal({ open, onClose, tab, onTabChange }: SettingsModalProps) {
  const { t } = useTranslation("settings");
  const { resetSettings } = useSettings();

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose],
  );

  if (!open) return null;

  // The settings repo runs on the desktop git engine, which mobile builds lack.
  const tabs = isMobilePlatform() ? TABS.filter(({ id }) => id !== "sync") : TABS;

  return (
    <div
      className="settings-overlay"
      onClick={handleBackdropClick}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t("modal.title")}
    >
      <div className="settings-modal settings-dialog">
        <nav className="settings-nav" aria-label={t("modal.title")}>
          <h2>{t("modal.title")}</h2>
          {tabs.map(({ id, Icon, groupStart }) => (
            <button
              type="button"
              key={id}
              ref={tab === id ? revealTab : undefined}
              className="settings-tab"
              data-group-start={groupStart}
              aria-current={tab === id ? "page" : undefined}
              onClick={() => onTabChange(id)}
            >
              <Icon />
              {t(`modal.tabs.${id}`)}
            </button>
          ))}
        </nav>

        <div className="settings-pane">
          <div className="settings-header">
            <h3>{t(`modal.tabs.${tab}`)}</h3>
            <button
              type="button"
              className="settings-close"
              onClick={onClose}
              aria-label={t("modal.close")}
            >
              <CloseIcon />
            </button>
          </div>

          {/* Keyed, so each section opens at its top. */}
          <div className="settings-body" key={tab}>
            {tab === "appearance" && <AppearanceTab onOpenPlugins={() => onTabChange("plugins")} />}
            {tab === "layout" && <LayoutTab />}
            {tab === "behavior" && <BehaviorTab />}
            {tab === "markdown" && <MarkdownTab />}
            {tab === "editor" && <EditorTab />}
            {tab === "hotkeys" && <HotkeysTab />}
            {tab === "ai" && <AITab />}
            {tab === "print" && <PrintTab />}
            {tab === "privacy" && <PrivacyTab />}
            {tab === "plugins" && <PluginsTab />}
            {tab === "sync" && <SettingsSyncTab />}
          </div>

          {/* Reset touches app settings only, so it would mislead under the plugin
              list and the settings repo. */}
          {tab !== "plugins" && tab !== "sync" && (
            <div className="settings-footer">
              <span>{t("modal.changesApply")}</span>
              <button type="button" className="settings-reset-btn" onClick={resetSettings}>
                {t("modal.reset")}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
