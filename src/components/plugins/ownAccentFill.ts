// The default dark theme fills buttons with its own cobalt (tokens.css). A
// stylesheet that brings its own accent gets the fill back on that accent, as
// it was before the fill had a token of its own.
export const OWN_ACCENT_FILL =
  ":root.dark{--glyph-accent-fill:var(--color-accent);--glyph-accent-fill-hover:var(--color-accent-hover)}";

// Where a theme sets its palette. A widget recoloring its own subtree is not a
// theme, and neither is a bare `html` rule, which loses to the app's `:root`.
const THEME_SELECTORS = new Set([":root", ".dark", ":root.dark", "html.dark"]);

/** `css` without its comments. Scanned, not matched, so an unclosed comment costs linear time. */
function withoutComments(css: string): string {
  let kept = "";
  let from = 0;
  for (;;) {
    const open = css.indexOf("/*", from);
    if (open < 0) return kept + css.slice(from);
    kept += css.slice(from, open);
    const close = css.indexOf("*/", open + 2);
    if (close < 0) return kept;
    from = close + 2;
  }
}

/** Whether a plugin stylesheet sets the accent for the whole app. Split, not matched, so a long sheet costs linear time. */
export function setsAccent(css: string): boolean {
  for (const rule of withoutComments(css).split("}")) {
    const brace = rule.lastIndexOf("{");
    if (brace < 0 || !/--color-accent\s*:/.test(rule.slice(brace + 1))) continue;
    // The selectors start after an enclosing at-rule's brace, or after a statement such as `@import`.
    const outerBrace = rule.lastIndexOf("{", brace - 1);
    const statementEnd = rule.lastIndexOf(";", brace - 1);
    const selectors = rule.slice(Math.max(outerBrace, statementEnd) + 1, brace).split(",");
    if (selectors.some((selector) => THEME_SELECTORS.has(selector.trim()))) return true;
  }
  return false;
}
