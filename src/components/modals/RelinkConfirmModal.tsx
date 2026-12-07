import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { RelinkRequest } from "@/lib/vault";
import { PromptModal } from "./PromptModal";
import { RelinkSection } from "./RelinkSection";

interface RelinkConfirmModalProps {
  request: RelinkRequest;
  onChoose: (confirmed: boolean) => void;
}

/**
 * Lists the files a rename or move rewrites links in, and those holding links
 * it breaks, before any of them is written, so backing out leaves every file
 * untouched.
 */
export function RelinkConfirmModal({ request, onChoose }: RelinkConfirmModalProps) {
  const { t } = useTranslation("workspace");
  const { root, files, stranded, unsaved } = request;
  const strandedId = useId();
  const rewrittenId = useId();
  const hasRewrites = files.length > 0;
  const hasStranded = stranded.length > 0;

  // The Enter that committed a rename can reach the prompt, so breaking links
  // is never what it confirms.
  const actions = (
    <>
      <button
        type="button"
        className="settings-secondary-btn"
        data-autofocus={hasStranded || undefined}
        onClick={() => onChoose(false)}
      >
        {t("relink.cancel")}
      </button>
      <button
        type="button"
        className="settings-primary-btn"
        data-autofocus={!hasStranded || undefined}
        onClick={() => onChoose(true)}
      >
        {hasRewrites ? t("relink.update") : t("relink.continueAnyway")}
      </button>
    </>
  );

  // Links that break come first, so a long list of rewritten files never
  // scrolls them out of sight.
  return (
    <PromptModal
      title={hasStranded ? t("relink.strandedTitle") : t("relink.title")}
      describedBy={[hasStranded && strandedId, hasRewrites && rewrittenId]
        .filter(Boolean)
        .join(" ")}
      onCancel={() => onChoose(false)}
      actions={actions}
    >
      {hasStranded && <RelinkSection id={strandedId} root={root} files={stranded} stranded />}
      {hasRewrites && (
        <RelinkSection id={rewrittenId} root={root} files={files} unsaved={unsaved} />
      )}
    </PromptModal>
  );
}
