import { IconBase } from "./IconBase";

export function FolderOpenIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M3 17V7a2 2 0 0 1 2-2h4l2 2.5h6a2 2 0 0 1 2 2V11" />
      <path d="M3 17l2.5-5a2 2 0 0 1 1.8-1H20a1 1 0 0 1 .9 1.4l-2.4 5.5a2 2 0 0 1-1.8 1.1H5a2 2 0 0 1-2-2z" />
    </IconBase>
  );
}
