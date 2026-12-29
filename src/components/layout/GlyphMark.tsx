// The app's mark, the same drawing as src-tauri/icons/icon.svg, in the
// theme's own fill so it follows a color scheme.
export function GlyphMark({ size = 27 }: { size?: number }) {
  return (
    <svg className="shrink-0" width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <rect x="16" y="16" width="480" height="480" rx="116" fill="var(--glyph-accent-fill)" />
      <path
        fill="var(--glyph-on-accent)"
        d="M254.64 131.19L254.64 316.08Q230.22 315.69 209.49 308.91Q188.75 302.12 173.44 288.75Q158.13 275.38 149.80 255.61Q141.47 235.84 141.47 210.26Q141.47 184.29 150.38 164.72Q159.29 145.15 176.35 132.16Q193.40 119.18 217.24 112.59Q241.08 106 270.92 106L370.53 106L370.53 130.81L339.91 132.74Q339.91 139.33 339.91 145.53Q339.53 165.69 339.53 185.84L339.53 325.38Q339.53 345.53 339.72 365.69Q339.91 385.84 339.91 406L286.43 406Q286.81 385.84 286.81 365.69L286.81 131.19"
      />
    </svg>
  );
}
