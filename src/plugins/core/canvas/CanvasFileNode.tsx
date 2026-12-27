import { useEffect, useState } from "react";
import { useCanvasHost } from "./canvasContext";
import { basename, workspaceFile } from "./filePaths";

interface CanvasFileNodeProps {
  file: string;
  interactive: boolean;
}

/** A file card: the image itself, or the name of the file it opens. */
export function CanvasFileNode({ file, interactive }: CanvasFileNodeProps) {
  const { imageUrl, openFile, filePath, workspaceRoot } = useCanvasHost();
  // Undefined until the app has answered, null when it is no image to show.
  const [src, setSrc] = useState<string | null>();

  // The root decides which images the app shows, so another one asks again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: workspaceRoot is read by the app
  useEffect(() => {
    let current = true;
    setSrc(undefined);
    imageUrl(file, filePath).then((url) => {
      if (current) setSrc(url);
    });
    return () => {
      current = false;
    };
  }, [imageUrl, file, filePath, workspaceRoot]);

  if (src) return <img className="glyph-canvas-node-image" src={src} alt={basename(file)} />;

  const name = <span className="glyph-canvas-node-file-name">{basename(file)}</span>;
  // A file outside the opened workspace is not opened.
  const target = src === null ? workspaceFile(file, filePath, workspaceRoot) : null;
  if (!interactive || target === null) {
    return (
      <div
        className="glyph-canvas-node-file"
        title={file}
        aria-busy={src === undefined || undefined}
      >
        {name}
      </div>
    );
  }
  return (
    <button
      type="button"
      className="glyph-canvas-node-file"
      onClick={() => openFile(target)}
      title={file}
    >
      {name}
    </button>
  );
}
