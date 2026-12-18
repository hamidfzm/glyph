import type { ReactNode } from "react";

interface IconBaseProps {
  className?: string;
  /** Rendered size in pixels. The drawing is always on the 24 unit grid. */
  size?: number;
  children: ReactNode;
}

// The frame every icon is drawn in, so all of them share one grid and stroke.
// Each icon lives in its own file and supplies only its geometry.
export function IconBase({ className = "", size = 16, children }: IconBaseProps) {
  return (
    <svg
      className={`inline-block shrink-0 ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}
