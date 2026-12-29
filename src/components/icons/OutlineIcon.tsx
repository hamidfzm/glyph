import { IconBase } from "./IconBase";

// A bulleted list whose indent suggests a table of contents.
export function OutlineIcon({ active = false }: { active?: boolean }) {
  const bullet = active ? "currentColor" : "none";
  return (
    <IconBase mirrored>
      <circle cx="4.5" cy="6" r="1.5" fill={bullet} />
      <path d="M10 6h10" />
      <circle cx="8" cy="12" r="1.5" fill={bullet} />
      <path d="M13.5 12H20" />
      <circle cx="8" cy="18" r="1.5" fill={bullet} />
      <path d="M13.5 18H20" />
    </IconBase>
  );
}
