import type { CSSProperties } from "react";
import { svgMaskUrl } from "@/lib/plugins/svgMask";

interface PluginIconProps {
  /** SVG markup from a plugin. */
  svg: string;
  className?: string;
}

/** A plugin's icon in the text colour, at the size of the app's own icons. */
export function PluginIcon({ svg, className = "" }: PluginIconProps) {
  return (
    <span
      className={`inline-block align-middle size-4 shrink-0 bg-current [-webkit-mask:var(--plugin-icon)_center/contain_no-repeat] [mask:var(--plugin-icon)_center/contain_no-repeat] ${className}`}
      style={{ "--plugin-icon": svgMaskUrl(svg) } as CSSProperties}
      data-plugin-icon=""
      aria-hidden="true"
    />
  );
}
