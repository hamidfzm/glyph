// Colors of a sidebar row (file tree, filtered files, outline), kept in one
// module so a selected row looks the same in all of them.

export const SELECTED_ROW_CLASS =
  "bg-[var(--glyph-accent-soft)] text-[var(--color-accent)] font-semibold";

export const ROW_CLASS =
  "text-[var(--color-text-secondary)] font-medium hover:bg-[var(--glyph-hover)] hover:text-[var(--color-text-primary)] active:bg-[var(--glyph-press)]";
