import { useTranslation } from "react-i18next";
import { relativeToRoot } from "@/lib/paths";
import type { RelinkedFile } from "@/lib/vault";

interface RelinkSectionProps {
  /** Id of the paragraph that introduces the list. */
  id: string;
  root: string;
  files: RelinkedFile[];
  /** The listed links break, rather than being rewritten. */
  stranded?: boolean;
  /** Paths of the listed files whose unsaved changes are saved first. */
  unsaved?: string[];
}

export function RelinkSection({ id, root, files, stranded, unsaved = [] }: RelinkSectionProps) {
  const { t } = useTranslation("workspace");

  return (
    <section className="prompt-section" data-tone={stranded ? "warning" : undefined}>
      <p id={id}>{stranded ? t("relink.strandedMessage") : t("relink.message")}</p>
      <ul aria-labelledby={id}>
        {files.map((file) => (
          <li key={file.path}>
            {/* Isolated: a count after a Latin path joins it in a right-to-left locale. */}
            <bdi>{relativeToRoot(file.path, root)}</bdi>{" "}
            <span className="prompt-detail">
              {stranded
                ? t("relink.strandedLinks", { count: file.links })
                : t("relink.links", { count: file.links })}
            </span>
            {unsaved.includes(file.path) && (
              <span className="prompt-detail"> {t("relink.unsaved")}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
