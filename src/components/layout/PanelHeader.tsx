import { ChevronLeftIcon } from "@/components/icons/ChevronLeftIcon";
import { ChevronRightIcon } from "@/components/icons/ChevronRightIcon";

interface PanelHeaderProps {
  label: string;
  side: "left" | "right";
  onCollapse: () => void;
  collapseTitle: string;
  // Extra action buttons rendered before the hide-panel button (e.g. the
  // file-explorer toolbar).
  actions?: React.ReactNode;
}

// Title row for a sidebar panel: uppercase label, optional action buttons, and
// a collapse button whose chevron points toward the panel's screen edge.
export function PanelHeader({ label, side, onCollapse, collapseTitle, actions }: PanelHeaderProps) {
  const chevronDirection = side === "left" ? "left" : "right";
  return (
    <div className="flex items-center justify-between gap-2 px-2 mb-2">
      <h3
        className="text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider truncate"
        title={label}
      >
        {label}
      </h3>
      <div className="flex items-center gap-0.5 shrink-0">
        {actions}
        <button
          type="button"
          onClick={onCollapse}
          className="pressable text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] p-0.5 rounded-[var(--glyph-radius-sm)] hover:bg-[var(--glyph-hover)] transition-colors"
          title={collapseTitle}
          aria-label={collapseTitle}
        >
          {chevronDirection === "left" ? (
            <ChevronLeftIcon className="h-4 w-4" />
          ) : (
            <ChevronRightIcon className="h-4 w-4" />
          )}
        </button>
      </div>
    </div>
  );
}
