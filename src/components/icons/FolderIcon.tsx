import { IconBase } from "./IconBase";

export function FolderIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </IconBase>
  );
}
