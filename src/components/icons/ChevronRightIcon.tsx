import { IconBase } from "./IconBase";

export function ChevronRightIcon({
  className = "",
  expanded = false,
  mirrored = true,
}: {
  className?: string;
  expanded?: boolean;
  /** False where the arrow names a key, not a direction of reading. */
  mirrored?: boolean;
}) {
  return (
    <IconBase
      // Mirrored, it points left, and app.css runs the quarter turn the other way.
      className={`transition-transform ${expanded ? "rotate-90" : ""} ${className}`}
      size={12}
      mirrored={mirrored}
    >
      <path d="M9.5 6l6 6-6 6" />
    </IconBase>
  );
}
