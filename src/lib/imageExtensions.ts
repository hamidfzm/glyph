import { extensionOf, hasExtension, IMAGE_EXTENSIONS } from "./extensionConfig";

export { IMAGE_EXTENSIONS };

// Images are deliberately kept out of `isSupportedFile` (the document set that
// feeds the graph and wikilink autocomplete); the file tree and `openFile` admit
// them on top of that gate.
export function isImageFile(path: string): boolean {
  return hasExtension(path, IMAGE_EXTENSIONS);
}

// Keys match the `image` list in src-tauri/extensions.json.
const IMAGE_MIME_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  avif: "image/avif",
  ico: "image/x-icon",
};

export function imageMimeType(path: string): string | undefined {
  // Only known keys are looked up, never `constructor` or `__proto__`.
  return isImageFile(path) ? IMAGE_MIME_TYPES[extensionOf(path) as string] : undefined;
}

/**
 * Whether `path` is an SVG. SVGs are text, so the image viewer renders them
 * from their inlined markup (a `data:` URL) rather than the asset protocol.
 */
export function isSvgFile(path: string): boolean {
  return hasExtension(path, ["svg"]);
}
