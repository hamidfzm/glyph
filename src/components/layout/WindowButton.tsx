import type { ReactNode } from "react";

interface WindowButtonProps {
  label: string;
  onClick: () => void;
  isClose?: boolean;
  children: ReactNode;
}

export function WindowButton({ label, onClick, isClose, children }: WindowButtonProps) {
  return (
    <button
      type="button"
      className="window-button"
      data-close={isClose}
      aria-label={label}
      data-tip={label}
      // The window's own buttons never took the focus from the document.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <span className="window-button-face">{children}</span>
    </button>
  );
}
