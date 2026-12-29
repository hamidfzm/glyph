// Typed text that had nowhere to go, per file. Kept outside the board so it is
// still there after a visit to another tab, where the user may paste it.

const lostTexts = new Map<string, readonly string[]>();

export function loadLostTexts(path: string): readonly string[] {
  return lostTexts.get(path) ?? [];
}

export function addLostText(path: string, text: string): void {
  if (text) lostTexts.set(path, [...loadLostTexts(path), text]);
}

export function forgetLostTexts(path: string): void {
  lostTexts.delete(path);
}
