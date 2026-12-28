import { useCanvasHost } from "./canvasContext";
import { isExternalLink } from "./externalLink";
import { setLinkAddress } from "./linkAddress";

interface CanvasLinkNodeProps {
  url: string;
  interactive: boolean;
}

/**
 * A link card. The URL is whatever the file's author wrote: one the app opens
 * outside opens like a markdown link, and anything else stays text, of which
 * the exports make no link either.
 */
export function CanvasLinkNode({ url, interactive }: CanvasLinkNodeProps) {
  const { openExternal } = useCanvasHost();
  const label = <span className="glyph-canvas-node-link-url">{url}</span>;
  const openable = isExternalLink(url);
  const cardRef = (card: HTMLElement | null) => {
    if (card) setLinkAddress(card, openable ? url : undefined);
  };
  if (!interactive || !openable) {
    return (
      <div ref={cardRef} className="glyph-canvas-node-link" title={openable ? url : undefined}>
        {label}
      </div>
    );
  }
  return (
    <button
      ref={cardRef}
      type="button"
      className="glyph-canvas-node-link"
      onClick={() => openExternal(url)}
      title={url}
    >
      {label}
    </button>
  );
}
