import { IconBase } from "./IconBase";

export function RestoreIcon({ size }: { size?: number }) {
  return (
    <IconBase size={size}>
      <rect x="4" y="8.5" width="11.5" height="11.5" rx="2" />
      <path d="M8.5 4.5H17a3 3 0 0 1 3 3V16" />
    </IconBase>
  );
}
