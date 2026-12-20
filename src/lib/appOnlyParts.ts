/**
 * The parts of a plugin's block that only work in the app: a live map, its
 * controls, its note and the tab stop that stands in for it. They are no part
 * of the document, so search, the image lightbox, the PDF's captures and the
 * canvas exports leave them out by this one selector (the document exports
 * strip every `data-export-ignore` part, and print hides a map's by its own
 * styles). Only a plugin can mark one: the sanitizer keeps both attributes out
 * of a document's own markup.
 */
export const APP_ONLY_PART = "[data-fenced-language] [data-export-ignore]";
