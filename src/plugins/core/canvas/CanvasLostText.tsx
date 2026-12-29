import { useCanvasHost } from "./canvasContext";

interface CanvasLostTextProps {
  text: string;
  onDismiss: () => void;
}

/** What the user was typing when the file changed so that it had nowhere to go, to copy. */
export function CanvasLostText({ text, onDismiss }: CanvasLostTextProps) {
  const { t } = useCanvasHost();
  return (
    <div className="glyph-canvas-lost-text" role="alert">
      <p>{t("canvasLostText.message")}</p>
      <pre>{text}</pre>
      <button type="button" onClick={onDismiss}>
        {t("canvasLostText.dismiss")}
      </button>
    </div>
  );
}
