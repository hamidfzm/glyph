import { useColorScheme } from "@/hooks/useColorScheme";

// The default dark theme fills buttons with its own cobalt (tokens.css). A
// scheme brings its own accent, so the fill goes back to following it.
const OWN_ACCENT_FILL =
  ":root.dark{--glyph-accent-fill:var(--color-accent);--glyph-accent-fill-hover:var(--color-accent-hover)}";

/**
 * The picked color scheme's stylesheet, the only scheme in the document. It
 * renders before the `ctx.ui.addStyles` sheets so those still win ties, and
 * nothing while its plugin is missing, which leaves the default palette.
 */
export function ColorSchemeStyle() {
  const { status } = useColorScheme();
  if (status.kind !== "active") return null;
  return (
    <>
      <style>{OWN_ACCENT_FILL}</style>
      <style data-color-scheme>{status.scheme.css}</style>
    </>
  );
}
