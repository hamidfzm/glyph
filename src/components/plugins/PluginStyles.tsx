import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { OWN_ACCENT_FILL, setsAccent } from "./ownAccentFill";

/**
 * Stylesheets contributed by plugins via `ctx.ui.addStyles`, rendered as
 * managed <style> elements after the app's own styles so plugin rules win
 * ties. Unloading a plugin removes its registry entries, which unmounts the
 * matching elements. Renders nothing without a provider or contributions.
 */
export function PluginStyles() {
  const plugins = usePluginsOptional();
  const styles = useRegistryEntries(plugins?.styles ?? null);

  if (styles.length === 0) return null;
  return (
    <>
      {styles.some((style) => setsAccent(style.css)) && <style>{OWN_ACCENT_FILL}</style>}
      {styles.map((style, index) => (
        // A sheet removed mid-list shifts the rest, and React rewrites each
        // reused element's text, so index keys still yield the right sheets.
        // biome-ignore lint/suspicious/noArrayIndexKey: no stable id on CSS text
        <style data-plugin-style key={index}>
          {style.css}
        </style>
      ))}
    </>
  );
}
