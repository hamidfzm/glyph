/** The row a key moves to in an open menu, or null when it moves nowhere:
 *  arrows wrap around the ends, and a character finds the next row starting
 *  with it. `current` is -1 while no row has focus. */
export function menuKeyTarget(key: string, labels: string[], current: number): number | null {
  const count = labels.length;
  if (count === 0) return null;
  switch (key) {
    case "ArrowDown":
      return (current + 1) % count;
    case "ArrowUp":
      return current <= 0 ? count - 1 : current - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
  }
  // Space presses the row.
  if ([...key].length !== 1 || key === " ") return null;
  const wanted = key.toLocaleLowerCase();
  for (let step = 1; step <= count; step++) {
    const index = (current + step) % count;
    if (labels[index].trim().toLocaleLowerCase().startsWith(wanted)) return index;
  }
  return null;
}
