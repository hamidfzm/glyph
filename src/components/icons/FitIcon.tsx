import { IconBase } from "./IconBase";

export function FitIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M9 4H4v5" />
      <path d="M20 9V4h-5" />
      <path d="M15 20h5v-5" />
      <path d="M4 15v5h5" />
    </IconBase>
  );
}
