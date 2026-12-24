import { useNotebookHost } from "./notebookContext";

/** Stands in for a notebook that cannot be shown. The attribute makes an export refuse, with the title as the reason. */
export function NotebookError({ detail }: { detail: string }) {
  const { t } = useNotebookHost();
  return (
    <div className="nb-error-state">
      <p data-render-error="" className="nb-error-title">
        {t("errorTitle")}
      </p>
      <p className="nb-error-detail">{detail}</p>
    </div>
  );
}
