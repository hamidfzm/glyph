// How the page names a local file: an absolute path in an attribute of the
// app's own, or an asset protocol URL made from one. Neither leads anywhere in
// an exported file, and both show the exporter's folder and account names.

const PATH_ATTRIBUTES = ["data-media-path", "data-wikilink-path", "data-embed-path"];
const URL_ATTRIBUTES = ["src", "href", "poster"];

// WebView2 and the Android WebView reach the asset protocol over http.
const ASSET_URL = /^(asset:|https?:\/\/asset\.localhost\/)/i;

export function isAssetUrl(url: string): boolean {
  return ASSET_URL.test(url);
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
    const res = await fetch(url);
    if (!res.ok) return false;
    el.setAttribute(attr, await blobToDataUrl(await res.blob()));
    return true;
  } catch {
    return false;
  }
}

/** The last pass of every export built from the page, once it has packed what it can. */
export function dropLocalPaths(root: Element): void {
  for (const name of PATH_ATTRIBUTES) {
    for (const el of root.querySelectorAll(`[${name}]`)) el.removeAttribute(name);
  }
  for (const name of URL_ATTRIBUTES) {
    for (const el of root.querySelectorAll(`[${name}]`)) {
      if (isAssetUrl(el.getAttribute(name) as string)) el.removeAttribute(name);
    }
  }
}
