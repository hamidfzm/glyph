/**
 * Block-level wrappers whose children are themselves blocks. Anything else a
 * writer has no rule for is inline-level.
 */
export const CONTAINER_TAGS = new Set([
  "div",
  "section",
  "article",
  "figure",
  "nav",
  "header",
  "footer",
  "main",
  "details",
]);
