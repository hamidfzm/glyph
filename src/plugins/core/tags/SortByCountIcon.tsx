// "Sort by count": bars shortening downward, the way the tag list reads once
// the most frequent tag is on top.
export function SortByCountIcon() {
  return (
    <svg
      className="inline-block shrink-0 rtl:-scale-x-100"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 6h16" />
      <path d="M4 12h10" />
      <path d="M4 18h5" />
    </svg>
  );
}
