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
      className={`transition-transform ${expanded ? "rotate-90" : ""} ${className}`}
      size={12}
    >
      <path d="M9.5 6l6 6-6 6" />
    </IconBase>
  );
}
