import { AnsiText } from "./AnsiText";
import { Markdown } from "./Markdown";
import { pickRichest } from "./mime";
import { useNotebookHost } from "./notebookContext";
import type { DataOutput } from "./types";

// Renders a notebook "execute_result" / "display_data" output, choosing the
// richest available MIME representation.
export function DataOutputView({ output }: { output: DataOutput }) {
  const { t } = useNotebookHost();
  const mime = pickRichest(output.data);
  if (!mime) {
    const interactive = Object.keys(output.data).find(
      (m) => m.startsWith("application/") && m !== "application/json",
    );
    return (
      <div className="nb-output-unsupported">
        {interactive ? t("unsupportedInteractive", { type: interactive }) : t("unsupported")}
      </div>
    );
  }

  const payload = output.data[mime];

  if (mime === "image/png" || mime === "image/jpeg") {
    return <img className="nb-output-image" src={`data:${mime};base64,${payload}`} alt="output" />;
  }
  if (mime === "image/svg+xml") {
    // Render via a data URL so the SVG can't execute embedded scripts.
    const src = `data:image/svg+xml;utf8,${encodeURIComponent(payload)}`;
    return <img className="nb-output-image" src={src} alt="output" />;
  }
  if (mime === "text/html") {
    // The app sanitizes the raw HTML it finds in markdown, so embedded HTML is
    // cleaned the same way it is everywhere else.
    return <Markdown className="nb-output-html" content={payload} />;
  }
  if (mime === "text/markdown") {
    return <Markdown className="nb-output-markdown" content={payload} />;
  }
  return <AnsiText className="nb-output-text" text={payload} />;
}
