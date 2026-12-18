/** The fonts a PDF embeds, by name without their subset prefix, sorted. */
export function embeddedFaces(bytes: Uint8Array): string[] {
  const pdf = new TextDecoder("latin1").decode(bytes);
  const faces = new Set(Array.from(pdf.matchAll(/\/BaseFont \/[A-Z]{6}\+([\w-]+)/g), (m) => m[1]));
  return [...faces].sort();
}

export const ROBOTO_FACES = [
  "Roboto-Italic",
  "Roboto-Medium",
  "Roboto-MediumItalic",
  "Roboto-Regular",
];
