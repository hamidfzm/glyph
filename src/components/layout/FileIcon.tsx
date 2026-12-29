import { FileTextIcon } from "@/components/icons/FileTextIcon";
import { ImageIcon } from "@/components/icons/ImageIcon";
import { PluginIcon } from "@/components/plugins/PluginIcon";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { isImageFile } from "@/lib/imageExtensions";
import { documentViewFor, documentViews } from "@/lib/plugins/documentViews";

/** The icon for the kind of file at `path`; a plugin's document view brings its own. */
export function FileIcon({ path, className }: { path: string; className?: string }) {
  const viewIcon = documentViewFor(path, useRegistryEntries(documentViews))?.icon;
  if (viewIcon) return <PluginIcon svg={viewIcon} className={className} />;
  if (isImageFile(path)) return <ImageIcon className={className} />;
  return <FileTextIcon className={className} />;
}
