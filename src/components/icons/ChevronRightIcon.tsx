import { IconBase } from "./IconBase";

export function ChevronRightIcon({
  className = "",
  expanded = false,
}: {
  className?: string;
  expanded?: boolean;
}) {
  return (
    <IconBase
      // Mirrored, it points left, so the quarter turn that points it down runs the other way.
      className={`transition-transform ${expanded ? "rotate-90 rtl:-rotate-90" : ""} ${className}`}
      size={12}
      mirrored
    >
      <path d="M9.5 6l6 6-6 6" />
    </IconBase>
  );
}
