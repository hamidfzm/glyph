import { useCanvasHost } from "./canvasContext";

/** Shown in place of a board that cannot be drawn. The attribute makes an export refuse, with the title as the reason. */
export function CanvasError({ detail }: { detail: string }) {
  const { t } = useCanvasHost();
  return (
    <div className="glyph-canvas-error" role="alert">
      <p data-render-error="">{t("canvasViewer.error")}</p>
      <code>{detail}</code>
    </div>
  );
}
