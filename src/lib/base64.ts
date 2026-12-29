// btoa and atob work on Latin-1 strings, so bytes cross them one char each.

export function bytesToBase64(bytes: Uint8Array): string {
  // In chunks: a font of several MB, one char at a time, takes seconds.
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return btoa(chunks.join(""));
}

/** Throws on input that is not base64, as `atob` does. */
export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
