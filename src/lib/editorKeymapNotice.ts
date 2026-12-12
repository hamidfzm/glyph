import type { Extension } from "@codemirror/state";
import { EditorView, showPanel } from "@codemirror/view";

// Styled here rather than in editor.css, which loads at startup.
const noticeTheme = EditorView.baseTheme({
  ".cm-keymap-notice": {
    padding: "6px 8px",
    fontSize: "13px",
    fontFamily: "var(--glyph-font, system-ui, -apple-system, sans-serif)",
    color: "var(--color-text-secondary)",
  },
});

/** A line across the top of the editor saying the chosen keymap is not in use. */
export function keymapNoticePanel(text: string): Extension {
  const panel = showPanel.of(() => {
    const dom = document.createElement("div");
    dom.className = "cm-keymap-notice";
    dom.setAttribute("role", "status");
    dom.dataset.printHide = "true";
    dom.textContent = text;
    return { dom, top: true };
  });
  return [noticeTheme, panel];
}
