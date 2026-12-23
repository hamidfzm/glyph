import { useNotebookHost } from "./notebookContext";

export function NotebookError({ detail }: { detail: string }) {
  const { t } = useNotebookHost();
  return (
    <div className="nb-error-state">
      <p className="nb-error-title">{t("errorTitle")}</p>
      <p className="nb-error-detail">{detail}</p>
    </div>
  );
}
