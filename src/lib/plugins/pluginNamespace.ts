import { NAMESPACES } from "@/lib/locales";

const APP_NAMESPACES: readonly string[] = [...NAMESPACES];

/**
 * Whether `namespace` is one of the app's own. `i18n.addResourceBundle`
 * overwrites existing keys, so a plugin registering under `plugins` or
 * `common` could rewrite the consent dialog or the external-link prompt. Any
 * other namespace but a core plugin's (`mayFillNamespace`) is a plugin's to
 * fill: the published template registers under a short name of its own, not
 * its id.
 */
export function isAppNamespace(namespace: string): boolean {
  return APP_NAMESPACES.includes(namespace);
}

// The id prefix the backend reserves for core plugins, each of which keeps its
// strings in the namespace named by its own id.
const CORE_PREFIX = "glyph.core.";

/**
 * Whether the plugin `pluginId` may register translations under `namespace`:
 * never under the app's own, and under a core plugin's only when it is that
 * plugin. A core plugin's strings can be what the user consents by, as the
 * label of the maps plugin's basemap switch is.
 */
export function mayFillNamespace(pluginId: string, namespace: string): boolean {
  if (isAppNamespace(namespace)) return false;
  return !namespace.startsWith(CORE_PREFIX) || namespace === pluginId;
}

/**
 * Whether the plugin `pluginId` may register translations for `locale` under
 * `namespace`. Both come from plugin code, a sandboxed worker's included, so
 * neither is known to be text, and i18next reads a locale holding a dot as a
 * path into any namespace, the app's own among them.
 */
export function mayRegisterTranslations(
  pluginId: string,
  locale: unknown,
  namespace: unknown,
): boolean {
  if (typeof locale !== "string" || typeof namespace !== "string") return false;
  return !locale.includes(".") && mayFillNamespace(pluginId, namespace);
}

const EXTERNAL_REFERENCE = /\burl\s*\(|\bimage-set\s*\(|@import\b/i;

// A hex escape eats one whitespace after it, read once newlines are normalized.
const CSS_ESCAPE = /\\([0-9a-f]{1,6})[ \t\n]?|\\([^\n])/gi;

/** In one pass, as the tokenizer reads them: `\75rl(` is `url(`, `\\75rl(` is not. */
function decodeCssEscapes(css: string): string {
  return css
    .replace(/\r\n?|\f/g, "\n")
    .replace(CSS_ESCAPE, (_, hex: string | undefined, char: string) => {
      if (hex === undefined) return char;
      const codePoint = Number.parseInt(hex, 16);
      return codePoint > 0x10ffff ? "\uFFFD" : String.fromCodePoint(codePoint);
    });
}

/**
 * Whether a stylesheet reaches outside the document: `url()`, `image-set()`
 * and `@import` make requests, and a selector on an attribute (`a[href^=…]`,
 * `[data-wikilink-path^=…]`) turns each one into a report of what the page
 * holds. A sandboxed plugin's fetch is fenced, so its CSS must be too.
 */
export function cssReachesOutside(css: string): boolean {
  return EXTERNAL_REFERENCE.test(decodeCssEscapes(css));
}
