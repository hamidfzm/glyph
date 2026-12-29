import { CellOutput } from "./CellOutput";
import { fenceCode } from "./fence";
import { makeOutputKeyer, promptLabel } from "./keys";
import { Markdown } from "./Markdown";
import type { NotebookCell as Cell } from "./types";

interface NotebookCellProps {
  cell: Cell;
  language: string;
}

export function NotebookCell({ cell, language }: NotebookCellProps) {
  if (cell.type === "markdown") {
    return <Markdown className="nb-cell nb-cell-markdown" content={cell.source} />;
  }

  if (cell.type === "raw") {
    return (
      <div className="nb-cell nb-cell-raw">
        <pre className="nb-raw">{cell.source}</pre>
      </div>
    );
  }

  // Code cell: input row with `In [n]:` prompt, then one row per output.
  const outputKey = makeOutputKeyer();
  return (
    <div className="nb-cell nb-cell-code">
      <div className="nb-row">
        <div className="nb-prompt nb-prompt-in">{promptLabel("In", cell.executionCount)}</div>
        <Markdown
          className="nb-row-body nb-code-source"
          content={fenceCode(cell.source, language)}
        />
      </div>
      {cell.outputs.map((output) => {
        const outCount = output.kind === "data" ? output.executionCount : null;
        return (
          <div className="nb-row nb-output-row" key={outputKey(output)}>
            <div className="nb-prompt nb-prompt-out">
              {outCount != null ? promptLabel("Out", outCount) : ""}
            </div>
            <div className="nb-row-body">
              <CellOutput output={output} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
