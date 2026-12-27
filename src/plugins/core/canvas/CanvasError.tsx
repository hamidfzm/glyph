import { useCanvasHost } from "./canvasContext";

/** Shown in place of a board whose file is not a canvas. */
export function CanvasError({ detail }: { detail: string }) {
  const { t } = useCanvasHost();
  return (
    <div className="glyph-canvas-error" role="alert">
      <p>{t("canvasViewer.error")}</p>
      <code>{detail}</code>
    </div>
  );
}
