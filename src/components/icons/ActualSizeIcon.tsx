import { IconBase } from "./IconBase";

// "1:1", for the lightbox "actual size" control.
export function ActualSizeIcon() {
  return (
    <IconBase>
      <path d="M5 8l3-2v12" />
      <path d="M15 8l3-2v12" />
      <path d="M12 10v.01" />
      <path d="M12 15v.01" />
    </IconBase>
  );
}
