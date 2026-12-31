import { useTranslation } from "react-i18next";
import { useCopyText } from "@/hooks/useCopyText";

interface CopyUpdateCommandButtonProps {
  command: string;
  className: string;
}

/** Copies the command that updates Glyph through its package manager. Glyph
 *  never runs it: most need elevation, and some replace the running app. */
export function CopyUpdateCommandButton({ command, className }: CopyUpdateCommandButtonProps) {
  const { t } = useTranslation("common");
  const { copied, copy } = useCopyText(command);

  return (
    <button type="button" className={className} onClick={copy} data-tip={command}>
      {copied ? t("copyButton.copied") : t("updateBanner.copyCommand")}
    </button>
  );
}
