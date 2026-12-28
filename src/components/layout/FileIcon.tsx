import { CanvasIcon } from "@/components/icons/CanvasIcon";
import { FileTextIcon } from "@/components/icons/FileTextIcon";
import { ImageIcon } from "@/components/icons/ImageIcon";
import { isCanvasFile } from "@/lib/canvasExtensions";
import { isImageFile } from "@/lib/imageExtensions";

/** The icon for the kind of file at `path`. */
export function FileIcon({ path, className }: { path: string; className?: string }) {
  if (isCanvasFile(path)) return <CanvasIcon className={className} />;
  if (isImageFile(path)) return <ImageIcon className={className} />;
  return <FileTextIcon className={className} />;
}
