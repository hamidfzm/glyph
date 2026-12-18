// The default dark theme fills buttons with its own cobalt (tokens.css). A
// stylesheet that brings its own accent gets the fill back on that accent, as
// it was before the fill had a token of its own.
export const OWN_ACCENT_FILL =
  ":root.dark{--glyph-accent-fill:var(--color-accent);--glyph-accent-fill-hover:var(--color-accent-hover)}";

// Where a theme sets its palette. A widget recoloring its own subtree is not a theme.
const THEME_SELECTORS = new Set([":root", "html", ".dark", ":root.dark", "html.dark"]);

/** Whether a plugin stylesheet sets the accent for the whole app. Split, not matched, so a long sheet costs linear time. */
export function setsAccent(css: string): boolean {
  for (const rule of css.split("}")) {
    const brace = rule.lastIndexOf("{");
    if (brace < 0 || !/--color-accent\s*:/.test(rule.slice(brace + 1))) continue;
    const selectors = rule.slice(rule.lastIndexOf("{", brace - 1) + 1, brace).split(",");
    if (selectors.some((selector) => THEME_SELECTORS.has(selector.trim()))) return true;
  }
  return false;
}
