// Small icon button for the sidebar panel header toolbar (new note, new folder,
// collapse/expand all).
export function ToolbarButton({
  onClick,
  title,
  command,
  children,
}: {
  onClick: () => void;
  /** Accessible name and tooltip. */
  title: string;
  /** The bindable command the button runs, whose shortcut its tooltip shows. */
  command?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="pressable p-0.5 rounded-[var(--glyph-radius-sm)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--glyph-hover)] transition-colors"
      aria-label={title}
      data-tip={title}
      data-tip-command={command}
    >
      {children}
    </button>
  );
}
