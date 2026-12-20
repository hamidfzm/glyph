import { IconBase } from "./IconBase";

export function ChevronLeftIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className} size={12} mirrored>
      <path d="M14.5 6l-6 6 6 6" />
    </IconBase>
  );
}
