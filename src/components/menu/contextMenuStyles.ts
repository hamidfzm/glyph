// Shared Tailwind class strings for the themed in-app context menu, kept in one
// module so the menu surface and its buttons stay visually in sync.

// The menu surface (root panel and submenu panels): themed with the app's own
// fonts and CSS color variables so it matches the UI instead of the OS menu.
// Positioning is deliberately NOT part of this class: the root panel is
// viewport-fixed while submenu panels anchor absolutely to their trigger row,
// so each surface declares its own (a `fixed` here once sent submenus
// off-screen, since their start-full offset resolved against the viewport).
// Stacked above the lightbox (z-index 200), whose tables hold selectable text.
export const SURFACE_CLASS =
  "z-[300] min-w-[12rem] p-1 rounded-[var(--glyph-radius)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[0_10px_30px_rgba(0,0,0,0.22)] text-[13px] text-[var(--color-text-primary)] select-none";

// A single menu row (action button or submenu trigger).
export const ITEM_CLASS =
  "flex w-full items-center justify-between gap-6 rounded-[var(--glyph-radius-sm)] px-2.5 py-1.5 text-left transition-colors hover:bg-[color-mix(in_srgb,var(--color-accent)_16%,transparent)] focus:bg-[color-mix(in_srgb,var(--color-accent)_16%,transparent)] active:bg-[color-mix(in_srgb,var(--color-accent)_26%,transparent)] outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-accent)]";
