// The default dark theme fills buttons with its own cobalt (tokens.css). A
// stylesheet that brings its own accent gets the fill back on that accent, as
// it was before the fill had a token of its own.
export const OWN_ACCENT_FILL =
  ":root.dark{--glyph-accent-fill:var(--color-accent);--glyph-accent-fill-hover:var(--color-accent-hover)}";

/** Whether a plugin stylesheet sets the accent, not merely reads it through `var()`. */
export const setsAccent = (css: string) => /--color-accent\s*:/.test(css);
