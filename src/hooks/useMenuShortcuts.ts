import { useEffect } from "react";
import { type MenuEventHandlers, menuEventActions } from "@/hooks/useMenuEvents";
import type { Platform } from "@/hooks/usePlatform";
import { useSettings } from "@/hooks/useSettings";
import { matchesAccelerator } from "@/lib/accelerator";
import { BINDABLE_COMMANDS } from "@/lib/bindableCommands";
import { resolveBindings } from "@/lib/keybindings";
import { KEYBOARD_EVENT } from "@/lib/keyboard";
import { hasInAppTitleBar } from "@/lib/platform";

interface UseMenuShortcutsOptions {
  platform: Platform;
  /** The same handler object passed to `useMenuEvents`. */
  handlers: MenuEventHandlers;
}

// Commands whose accelerator is already served by a dedicated document
// listener; running them here as well would fire the action twice.
const HANDLED_ELSEWHERE = new Set(["open-command-palette"]);

/**
 * Runs the menu commands' shortcuts where Glyph draws the menu itself: with no
 * native menu, nothing else does. On macOS the native items' key equivalents
 * run them, so this stays off rather than run each one twice.
 *
 * Commands registered with `nativeMenu: false` already have their own document
 * listeners and are skipped, as is anything in HANDLED_ELSEWHERE.
 */
export function useMenuShortcuts({ platform, handlers }: UseMenuShortcutsOptions) {
  const { settings } = useSettings();
  const overrides = settings.keybindings.overrides;

  useEffect(() => {
    if (!hasInAppTitleBar(platform)) return;
    const resolved = resolveBindings(overrides);
    const actions = menuEventActions(handlers);
    const bindings = BINDABLE_COMMANDS.flatMap((command) => {
      if (!command.nativeMenu || !command.event || HANDLED_ELSEWHERE.has(command.id)) return [];
      const run = actions[command.event];
      const accelerator = resolved.get(command.id);
      if (!run || !accelerator) return [];
      return [[accelerator, run] as const];
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      for (const [accelerator, run] of bindings) {
        if (!matchesAccelerator(event, accelerator, platform)) continue;
        event.preventDefault();
        run();
        return;
      }
    };
    document.addEventListener(KEYBOARD_EVENT.KeyDown, handleKeyDown);
    return () => document.removeEventListener(KEYBOARD_EVENT.KeyDown, handleKeyDown);
  }, [platform, handlers, overrides]);
}
