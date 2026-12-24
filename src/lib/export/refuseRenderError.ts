/**
 * Refuse to export a document whose render threw, whole or in part (see
 * RenderError): the file would hold the message in place of the content.
 */
export function refuseRenderError(root: Element): void {
  const failed = root.querySelector("[data-render-error]");
  if (failed) throw new Error(failed.textContent);
}
