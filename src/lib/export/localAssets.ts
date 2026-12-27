import { invoke } from "@tauri-apps/api/core";
import { imageMimeType } from "@/lib/imageExtensions";
import { displayName } from "@/lib/paths";

// How the page names a local file: an absolute path in an attribute of the
// app's own, or an asset protocol URL made from one. Neither leads anywhere in
// an exported file, and both show the exporter's folder and account names.

const PATH_ATTRIBUTES = ["data-media-path", "data-wikilink-path", "data-embed-path"];

// WebView2 and the Android WebView reach the asset protocol over http.
const ASSET_URL = /^(asset:\/\/localhost|https?:\/\/asset\.localhost)\//i;

export function isAssetUrl(url: string): boolean {
  return ASSET_URL.test(url);
}

/** Whether the page can show a local file but not fetch it: `connect-src` does
 *  not list WebKit's `asset:` scheme, so the backend reads the file instead. */
export function isUnfetchable(url: string): boolean {
  return url.startsWith("asset:");
}

/** Read a file by its unfetchable URL, after the backend's own access check.
 *  Rejects for one it refuses, or one over `limit` bytes. */
export async function readLocalFile(url: string, limit?: number): Promise<Uint8Array<ArrayBuffer>> {
  const path = decodeURIComponent(new URL(url).pathname.slice(1));
  return new Uint8Array(await invoke<ArrayBuffer>("read_media_file", { path, limit }));
}

async function readImage(url: string): Promise<Blob | null> {
  if (isUnfetchable(url)) {
    return new Blob([await readLocalFile(url)], { type: imageMimeType(url) });
  }
  const res = await fetch(url);
  return res.ok ? await res.blob() : null;
}

/** Every element that shows an image, with the attribute that names it. */
const IMAGE_ATTRIBUTES = [
  ["img", "src"],
  ["image", "href"],
  ["video", "poster"],
] as const;

export interface ImageReference {
  el: Element;
  attr: string;
  url: string;
}

export function imageReferences(root: Element): ImageReference[] {
  return IMAGE_ATTRIBUTES.flatMap(([tag, attr]) =>
    Array.from(root.querySelectorAll(`${tag}[${attr}]`), (el) => ({
      el,
      attr,
      url: el.getAttribute(attr) as string,
    })),
  );
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Inline an image as a data URI. Returns whether it could be read; the
 *  attribute is left as it was when it could not. */
export async function embedImage({ el, attr, url }: ImageReference): Promise<boolean> {
  try {
    const image = await readImage(url);
    if (!image) return false;
    el.setAttribute(attr, await blobToDataUrl(image));
    return true;
  } catch {
    return false;
  }
}

/** The last pass of every export built from the page, once it has packed what it can.
 *  An image that could not be read leaves its file name, as a player does. */
export function dropLocalPaths(root: Element): void {
  for (const img of root.querySelectorAll("img")) {
    const src = img.getAttribute("src") ?? "";
    if (isAssetUrl(src) && !img.getAttribute("alt")) img.setAttribute("alt", displayName(src));
  }
  // Without its `href` an SVG `<image>` draws nothing, and the PDF engine refuses it.
  for (const icon of root.querySelectorAll("image[href]")) {
    if (isAssetUrl(icon.getAttribute("href") as string)) icon.remove();
  }
  for (const name of PATH_ATTRIBUTES) {
    for (const el of root.querySelectorAll(`[${name}]`)) el.removeAttribute(name);
  }
  for (const el of root.querySelectorAll("*")) {
    for (const { name, value } of Array.from(el.attributes)) {
      if (isAssetUrl(value)) el.removeAttribute(name);
    }
  }
}
