import type { ReactNode } from "react";

interface EmptyStateRowProps {
  icon: ReactNode;
  label: string;
  /** Quiet text at the end of the row: a shortcut, or the folder a file is in. */
  detail?: ReactNode;
  title?: string;
  onClick: () => void;
}

/** One line of the welcome screen: something to start, or a file to go back to. */
export function EmptyStateRow({ icon, label, detail, title, onClick }: EmptyStateRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="group flex items-center gap-2.5 w-full min-h-[34px] px-2.5 rounded-[var(--glyph-radius-sm)] text-start text-[length:var(--glyph-text-md)] text-[var(--color-text-primary)] hover:bg-[var(--glyph-hover)] active:bg-[var(--glyph-press)] transition-colors [@media(hover:none)]:min-h-11"
    >
      <span className="flex shrink-0 text-[var(--color-text-secondary)] group-hover:text-[var(--color-accent)]">
        {icon}
      </span>
      <span className="truncate" dir="auto">
        {label}
      </span>
      {detail && (
        <span className="ms-auto ps-2 shrink-0 max-w-[45%] truncate text-[length:var(--glyph-text-sm)] text-[var(--color-text-secondary)]">
          {detail}
        </span>
      )}
    </button>
  );
}
