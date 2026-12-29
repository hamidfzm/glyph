import { IconBase } from "./IconBase";

export function CloseIcon({ size }: { size?: number }) {
  return (
    <IconBase size={size}>
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </IconBase>
  );
}
