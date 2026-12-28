// Shared Tailwind class strings for the themed in-app menus, kept in one
// module so the menu surface and its rows stay visually in sync.

// A menu surface (the root panel and its submenus): themed with the app's own
// fonts and CSS color variables so it matches the UI instead of the OS menu.
// Stacked above the lightbox (z-index 200), whose tables hold selectable text.
// A menu taller than the window scrolls.
export const SURFACE_CLASS =
  "fixed z-[300] flex flex-col min-w-[208px] max-w-[340px] max-h-[calc(100vh-8px)] overflow-y-auto p-1 rounded-[10px] border border-[var(--color-border)] bg-[var(--glyph-raised)] shadow-[0_10px_30px_rgba(0,0,0,0.22)] text-[13px] text-[var(--color-text-primary)] select-none outline-hidden";

// A single menu row (action button or submenu trigger). `outline-hidden` still
// draws in a high-contrast theme, where a row's ground does not show.
export const ITEM_CLASS =
  "flex shrink-0 w-full h-[30px] items-center gap-[9px] rounded-[var(--glyph-radius-sm)] px-2 text-start whitespace-nowrap hover:bg-[var(--glyph-hover)] focus:bg-[var(--glyph-hover)] aria-expanded:bg-[var(--glyph-hover)] active:bg-[var(--glyph-press)] outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-accent)] in-data-pointer:focus:outline-hidden!";

export const DISABLED_CLASS =
  "text-[var(--color-text-tertiary)] opacity-60 hover:bg-transparent active:bg-transparent";

export const DANGER_CLASS =
  "text-[#e5484d] hover:bg-[color-mix(in_srgb,#e5484d_10%,transparent)] focus:bg-[color-mix(in_srgb,#e5484d_10%,transparent)]";

// What a row shows at its far end: a shortcut, a check, a submenu's arrow.
export const ITEM_END_CLASS =
  "ms-auto ps-6 shrink-0 text-[length:var(--glyph-text-sm)] text-[var(--color-text-tertiary)]";
