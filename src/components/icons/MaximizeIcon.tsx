import { IconBase } from "./IconBase";

export function MaximizeIcon({ size }: { size?: number }) {
  return (
    <IconBase size={size}>
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </IconBase>
  );
}
