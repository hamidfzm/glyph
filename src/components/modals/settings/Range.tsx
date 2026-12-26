import type { CSSProperties } from "react";

interface RangeProps {
  /** Accessible name; the row's visible label is not tied to the input. */
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** The value as shown beside the slider. */
  display: string;
  onChange: (value: number) => void;
}

// Settings form primitive: a slider with its value beside it.
export function Range({ label, value, min, max, step, display, onChange }: RangeProps) {
  const fill = `${((value - min) / (max - min)) * 100}%`;
  return (
    <div className="settings-range">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--fill": fill } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="settings-range-value">{display}</span>
    </div>
  );
}
