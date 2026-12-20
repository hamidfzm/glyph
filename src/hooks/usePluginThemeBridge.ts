import { useLayoutEffect } from "react";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useColorScheme } from "@/hooks/useColorScheme";
import { useIsDarkMode } from "@/hooks/useIsDarkMode";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { notifyPluginThemeChange } from "@/lib/plugins/appState";

/**
 * Tell plugins when the app's colors change (`ctx.ui.onThemeChange`): light or
 * dark, the picked color scheme, or a plugin stylesheet. It fires after the
 * commit, once a new sheet is in the document.
 */
export function usePluginThemeBridge(): void {
  const isDark = useIsDarkMode();
  const styles = useRegistryEntries(usePluginsOptional()?.styles);
  const { status } = useColorScheme();
  const activeScheme = status.kind === "active" ? status.scheme : null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: each one is a change of colors, not a value the effect reads
  useLayoutEffect(() => notifyPluginThemeChange(), [isDark, styles, activeScheme]);
}
