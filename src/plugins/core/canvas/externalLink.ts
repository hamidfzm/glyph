// The links the app opens outside, as `ctx.navigation.openExternal` takes them;
// src/lib/externalLink.test.ts pins the two together.
const EXTERNAL_SCHEME = /^(https?|mailto|tel):/i;

export function isExternalLink(url: string): boolean {
  return EXTERNAL_SCHEME.test(url.trim());
}
