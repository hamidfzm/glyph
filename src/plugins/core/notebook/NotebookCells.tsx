import { makeCellKeyer } from "./keys";
import { NotebookCell } from "./NotebookCell";
import { useNotebookHost } from "./notebookContext";
import type { Notebook } from "./types";

export function NotebookCells({ notebook }: { notebook: Notebook }) {
  const { t } = useNotebookHost();
  if (notebook.cells.length === 0) return <div className="nb-empty-state">{t("empty")}</div>;

  const cellKey = makeCellKeyer();
  return notebook.cells.map((cell) => (
    <NotebookCell key={cellKey(cell.type)} cell={cell} language={notebook.languageHint} />
  ));
}
