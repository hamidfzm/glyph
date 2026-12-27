import { useCanvasHost } from "./canvasContext";
import { isExternalLink } from "./externalLink";

interface CanvasLinkNodeProps {
  url: string;
  interactive: boolean;
}

/**
 * A link card. The URL is whatever the file's author wrote: one the app opens
 * outside opens like a markdown link, and anything else stays text, of which
 * the exports (which read the card's title) make no link either.
 */
export function CanvasLinkNode({ url, interactive }: CanvasLinkNodeProps) {
  const { openExternal } = useCanvasHost();
  const label = <span className="glyph-canvas-node-link-url">{url}</span>;
  const openable = isExternalLink(url);
  if (!interactive || !openable) {
    return (
      <div className="glyph-canvas-node-link" title={openable ? url : undefined}>
        {label}
      </div>
    );
  }
  return (
    <button
      type="button"
      className="glyph-canvas-node-link"
      onClick={() => openExternal(url)}
      title={url}
    >
      {label}
    </button>
  );
}
