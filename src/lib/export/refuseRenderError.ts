/**
 * Refuse to export a document that failed to render, whole or in part: its
 * file would hold the error's text in place of the content and pass for complete.
 */
export function refuseRenderError(root: Element): void {
  const failed = root.querySelector("[data-render-error]");
  if (failed) throw new Error(failed.textContent);
}
