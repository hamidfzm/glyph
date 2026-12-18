/**
 * The parts of a plugin's block that only work in the app: a live map, its
 * controls and its note. They are no part of the document, so search, the
 * image lightbox and every export pass leave them out by this one selector.
 * Only a plugin can mark one: the sanitizer keeps `data-export-ignore` out of
 * a document's own markup.
 */
export const APP_ONLY_PART = "[data-fenced-language] [data-export-ignore]";
