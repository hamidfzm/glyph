import { useLayoutEffect, useRef } from "react";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import { usePlatform } from "@/hooks/usePlatform";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { useSettings } from "@/hooks/useSettings";
import { useTooltipTarget } from "@/hooks/useTooltipTarget";
import { formatAccelerator } from "@/lib/accelerator";
import { BINDABLE_COMMANDS } from "@/lib/bindableCommands";
import { resolveBindings } from "@/lib/keybindings";
import { pluginBindableCommands } from "@/lib/plugins/commandBindings";
import { tooltipPosition } from "@/lib/tooltipPosition";

/**
 * The one tooltip of the shell's icon buttons. A button says what it reads
 * with `data-tip`, and with `data-tip-command` which command's shortcut goes
 * beside it. Hidden from assistive tech: the button's own label names it.
 */
export function TooltipLayer() {
  const target = useTooltipTarget();
  const ref = useRef<HTMLDivElement>(null);
  const platform = usePlatform();
  const { settings } = useSettings();
  const plugins = useRegistryEntries(usePluginsOptional()?.commands);

  useLayoutEffect(() => {
    const tip = ref.current;
    if (!target || !tip) return;
    const view = { width: window.innerWidth, height: window.innerHeight };
    const { left, top } = tooltipPosition(
      target.button.getBoundingClientRect(),
      tip.getBoundingClientRect(),
      view,
      // The title row, where the window's buttons are.
      target.button.closest(".window-bar")?.getBoundingClientRect().bottom,
    );
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }, [target]);

  if (!target) return null;
  const { tip, tipCommand } = target.button.dataset;
  const shortcut =
    tipCommand &&
    resolveBindings(settings.keybindings.overrides, [
      ...BINDABLE_COMMANDS,
      ...pluginBindableCommands(plugins),
    ]).get(tipCommand);
  return (
    <div
      ref={ref}
      // A new element per button, so each one's fade starts over.
      key={tip}
      className="glyph-tooltip"
      aria-hidden="true"
      data-print-hide="true"
      data-instant={target.instant || undefined}
      style={{ left: 0, top: 0 }}
    >
      <span>{tip}</span>
      {shortcut && <kbd>{formatAccelerator(shortcut, platform)}</kbd>}
    </div>
  );
}
