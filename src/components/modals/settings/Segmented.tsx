// Settings form primitive: a segmented single-choice button group.
export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  /** `undefined` while nothing is chosen yet. */
  value: T | undefined;
  options: { value: T; label: string; title?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="settings-segmented">
      {options.map((opt) => (
        <button
          type="button"
          key={opt.value}
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
          title={opt.title}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
