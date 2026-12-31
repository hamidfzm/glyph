import { useTranslation } from "react-i18next";
import { CheckIcon } from "@/components/icons/CheckIcon";
import { LinkIcon } from "@/components/icons/LinkIcon";
import { useCopyText } from "@/hooks/useCopyText";

/**
 * Hover-revealed button next to a heading that copies the heading's in-document
 * anchor (`#<id>`) to the clipboard. Shows a check icon for 2s after a
 * successful copy, then reverts. Mirrors CopyButton's interaction, but copies an
 * anchor rather than code and carries its own label/icon set.
 */
export function HeadingAnchor({ id }: { id: string }) {
  const { t } = useTranslation("common");
  const { copied, copy } = useCopyText(`#${id}`);

  return (
    <button
      type="button"
      className={`heading-anchor${copied ? " copied" : ""}`}
      onClick={copy}
      aria-label={copied ? t("copyButton.copied") : t("headingAnchor.label")}
    >
      {copied ? <CheckIcon /> : <LinkIcon />}
    </button>
  );
}
