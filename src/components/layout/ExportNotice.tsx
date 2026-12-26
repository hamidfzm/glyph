import { useTranslation } from "react-i18next";
import { CheckIcon } from "@/components/icons/CheckIcon";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { WarningIcon } from "@/components/icons/WarningIcon";
import type { ExportNoticeContent } from "@/hooks/useExportNotice";
import { exportNoticeTone } from "@/lib/exportNoticeTone";

interface ExportNoticeProps {
  notice: ExportNoticeContent;
  onDismiss: () => void;
}

/**
 * Toast for an export that needs the user's attention after it ended. A
 * website that was written with something falling short is a warning, one
 * message per shortfall; a refusal or a failed export is an error. A copied
 * share link is information, and an alert too, since a status region is not
 * reliably announced when it appears with its text. Unlike the progress toast
 * it does not go away on its own: an export can outlast the user's attention,
 * and a copied link's notice says the link carries the whole document.
 */
export function ExportNotice({ notice, onDismiss }: ExportNoticeProps) {
  const { t } = useTranslation("common");
  const tone = exportNoticeTone(notice);
  const messages = notice.kind === "siteWarnings" ? notice.warnings : [notice];
  return (
    <div
      role="alert"
      data-export-ignore="true"
      className="glyph-toast pointer-events-auto"
      data-tone={tone}
    >
      <span className="glyph-toast-icon">{tone === "info" ? <CheckIcon /> : <WarningIcon />}</span>
      <div className="min-w-0 max-h-[40vh] overflow-y-auto wrap-break-word space-y-3">
        {messages.map((message) => (
          <div key={message.kind}>
            <p>{t(`exportNotice.${message.kind}`)}</p>
            {/* Isolated: the reason is in its source's language and may hold a path. */}
            {"reason" in message && (
              <bdi className="block mt-1 text-[var(--color-text-secondary)]">{message.reason}</bdi>
            )}
            {"more" in message && message.more > 0 && (
              <p className="mt-1 text-[var(--color-text-secondary)]">
                {t("exportNotice.assetsFailedMore", { count: message.more })}
              </p>
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        className="-my-0.75 -mx-1.5 p-1.5 shrink-0 cursor-pointer rounded-[var(--glyph-radius-sm)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-accent)]"
        onClick={onDismiss}
        aria-label={t("exportNotice.dismiss")}
      >
        <CloseIcon size={14} />
      </button>
    </div>
  );
}
