import { IconBase } from "./IconBase";

export function GraphIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="9" r="2.5" />
      <circle cx="10" cy="18" r="2.5" />
      <path d="M8.4 6.6l7.2 1.8" />
      <path d="M6.8 8.4l2.4 7.2" />
      <path d="M16.3 10.8l-4.6 5.3" />
    </IconBase>
  );
}
