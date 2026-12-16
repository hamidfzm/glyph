import { IconBase } from "./IconBase";

export function CanvasIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <rect x="3" y="4" width="8" height="6" rx="1.5" />
      <rect x="13" y="14" width="8" height="6" rx="1.5" />
      <path d="M11 7h4a2 2 0 0 1 2 2v5" />
    </IconBase>
  );
}
