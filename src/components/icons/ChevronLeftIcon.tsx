import { IconBase } from "./IconBase";

export function ChevronLeftIcon({
  className,
  mirrored = true,
}: {
  className?: string;
  /** False where the arrow names a key, not a direction of reading. */
  mirrored?: boolean;
}) {
  return (
    <IconBase className={className} size={12} mirrored={mirrored}>
      <path d="M14.5 6l-6 6 6 6" />
    </IconBase>
  );
}
