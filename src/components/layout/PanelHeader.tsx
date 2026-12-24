interface PanelHeaderProps {
  label: string;
  /** Buttons that act on the panel. They show while the pointer or the focus
   *  is in the panel (its root carries `group/panel`), and always on touch. */
  actions?: React.ReactNode;
}

// Title row for a section of the sidebar: a small uppercase label and the
// section's action buttons.
export function PanelHeader({ label, actions }: PanelHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-2 min-h-5 px-2 mt-[26px] mb-[9px]">
      <h3
        className="text-[length:var(--glyph-text-xs)] font-semibold text-[var(--color-text-secondary)] uppercase tracking-[1.3px] truncate"
        title={label}
      >
        {label}
      </h3>
      {actions && (
        <div className="flex items-center gap-0.5 shrink-0 opacity-0 transition-opacity group-hover/panel:opacity-100 group-focus-within/panel:opacity-100 [@media(hover:none)]:opacity-100">
          {actions}
        </div>
      )}
    </div>
  );
}
