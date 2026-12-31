import { useTranslation } from "react-i18next";
import { WarningIcon } from "@/components/icons/WarningIcon";
import type { WorkspaceNotice } from "@/hooks/useWorkspaceNotice";
import { Banner } from "./Banner";

interface WorkspaceNoticeBannerProps {
  notice: WorkspaceNotice | null;
  onDismiss: () => void;
}

/**
 * Bar shown for a workspace notice (see #262): a refusal (the folder overlaps an
 * open workspace, or sits inside another workspace's `.glyph/`), a failure (a
 * document that would not open or save, a file tree action that did not work) or a
 * warning (the folder opened despite sitting inside a parent git repo). The close
 * button always hides it. Refusals also auto-dismiss, while warnings stay up until
 * dismissed (see `useWorkspaceNotice`).
 */
export function WorkspaceNoticeBanner({ notice, onDismiss }: WorkspaceNoticeBannerProps) {
  // The notice text lives in the `workspace` namespace; the dismiss label in
  // `common`. Resolving here (not at notice-creation time) re-localizes the
  // open banner when the user switches language.
  const { t } = useTranslation(["common", "workspace"]);
  if (!notice) return null;

  return (
    <Banner
      isWarning
      icon={<WarningIcon />}
      dismissLabel={t("workspaceBanner.dismiss")}
      onDismiss={onDismiss}
    >
      {t(notice.key, { ns: "workspace", ...notice.values })}
    </Banner>
  );
}
