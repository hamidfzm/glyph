import { useTranslation } from "react-i18next";
import { CheckIcon } from "@/components/icons/CheckIcon";
import { CopyIcon } from "@/components/icons/CopyIcon";
import { useCopyText } from "@/hooks/useCopyText";

/**
 * Copy-to-clipboard button for code blocks. Shows a check icon for 2s after a
 * successful copy, then reverts.
 */
export function CopyButton({ text }: { text: string }) {
  const { t } = useTranslation("common");
  const { copied, copy } = useCopyText(text);

  return (
    <button
      type="button"
      className={`code-copy-button${copied ? " copied" : ""}`}
      onClick={copy}
      data-print-hide="true"
      aria-label={copied ? t("copyButton.copied") : t("copyButton.label")}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </button>
  );
}
