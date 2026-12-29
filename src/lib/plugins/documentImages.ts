import { resolveAssetRef } from "@/components/markdown/resolveAssetRef";
import { isDocumentAssetMirrored, mirrorDocumentAsset } from "@/lib/documentAssets";
import { isImageFile } from "@/lib/imageExtensions";
import { clampRootFor } from "@/lib/relativePath";

/** `ctx.documents.imageUrl`, under the same workspace clamp as a markdown image. */
export async function documentImageUrl(
  path: string,
  documentPath: string,
  workspaceRoot: string | null,
): Promise<string | null> {
  if (!isImageFile(path)) return null;
  const root = clampRootFor(documentPath, workspaceRoot ?? undefined);
  const resolved = resolveAssetRef(path, documentPath, root);
  // A loose document's folder is not in the asset scope: the backend checks
  // each file. One it refuses keeps its URL, which then fails to load.
  if (!root && resolved.path && !isDocumentAssetMirrored(resolved.path)) {
    await mirrorDocumentAsset(resolved.path).catch(() => undefined);
  }
  return resolved.src ?? null;
}
