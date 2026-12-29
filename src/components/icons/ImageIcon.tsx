import { IconBase } from "./IconBase";

export function ImageIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M4 18l5-4.5 3 2.5 4-4.5 4.5 4.5" />
    </IconBase>
  );
}
