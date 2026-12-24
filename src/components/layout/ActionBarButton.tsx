interface ActionBarButtonProps {
  onClick: () => void;
  /** Accessible name. Also the tooltip unless `title` overrides it. */
  label: string;
  title?: string;
  /** Set on a button that holds a state: it is announced as pressed or not. */
  active?: boolean;
  children: React.ReactNode;
}

// The tab bar's icon button, shared by every action group in it (mode toggles,
// AI chat, the command palette, and plugin commands).
export function ActionBarButton({
  onClick,
  label,
  title = label,
  active,
  children,
}: ActionBarButtonProps) {
  return (
    <button
      type="button"
      className="mode-toggle-btn"
      data-active={active || undefined}
      aria-pressed={active}
      onClick={onClick}
      aria-label={label}
      title={title}
    >
      {children}
    </button>
  );
}
