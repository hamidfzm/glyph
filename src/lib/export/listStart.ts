/** The number an ordered list starts at: 1 unless it names one Markdown could, of up to nine digits. */
export function listStart(list: Element): number {
  const start = list.getAttribute("start") ?? "";
  return /^\d{1,9}$/.test(start) ? Number(start) : 1;
}
