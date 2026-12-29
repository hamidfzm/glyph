import { useEffect, useRef } from "react";
import { type MenuEventHandlers, menuEventActions } from "@/hooks/useMenuEvents";
import type { Platform } from "@/hooks/usePlatform";
import { useSettings } from "@/hooks/useSettings";
import { matchesAccelerator } from "@/lib/accelerator";
import { isAppCovered } from "@/lib/appCover";
import type { MenuFlags } from "@/lib/appMenu";
import { BINDABLE_COMMANDS, type BindableCommand } from "@/lib/bindableCommands";
import { resolveBindings } from "@/lib/keybindings";
import { KEYBOARD_EVENT } from "@/lib/keyboard";
import { hasInAppTitleBar } from "@/lib/platform";

interface UseMenuShortcutsOptions {
  platform: Platform;
  /** The same handler object passed to `useMenuEvents`. */
  handlers: MenuEventHandlers;
  flags: MenuFlags;
}

// Commands whose accelerator is already served by a dedicated document
// listener; running them here as well would fire the action twice.
const HANDLED_ELSEWHERE = new Set(["open-command-palette"]);

/**
 * Runs the menu commands' shortcuts where Glyph draws the menu itself: with no
 * native menu, nothing else does. On macOS the native items' key equivalents
 * run them, so this stays off rather than run each one twice. As there, the
 * shortcut of a disabled item does nothing, and the webview's own (its find bar,
 * its print dialog) does not run in its place. Nor does anything run on a
 * document that a dialog covers, except closing the window.
 *
 * Commands registered with `nativeMenu: false` already have their own document
 * listeners and are not run here, as is anything in HANDLED_ELSEWHERE.
 */
export function useMenuShortcuts({ platform, handlers, flags }: UseMenuShortcutsOptions) {
  const { settings } = useSettings();
  const overrides = settings.keybindings.overrides;
  const flagsRef = useRef(flags);
  flagsRef.current = flags;

  useEffect(() => {
    if (!hasInAppTitleBar(platform)) return;
    const resolved = resolveBindings(overrides);
    const actions = menuEventActions(handlers);
    // A key the user chose wins over another command's default.
    const isOwnChoice = ({ id }: BindableCommand) => (overrides[id] ? 0 : 1);
    const commands = [...BINDABLE_COMMANDS].sort((a, b) => isOwnChoice(a) - isOwnChoice(b));
    const bindings = commands.flatMap((command) => {
      if (!command.nativeMenu || !command.event || HANDLED_ELSEWHERE.has(command.id)) return [];
      const run = actions[command.event];
      const accelerator = resolved.get(command.id);
      if (!run || !accelerator) return [];
      return [{ id: command.id, accelerator, run, enabled: command.enabled ?? [] }];
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      const bound = bindings.find(({ accelerator }) =>
        matchesAccelerator(event, accelerator, platform),
      );
      if (!bound) return;
      event.preventDefault();
      // The image viewer and a plugin overlay do not keep their keys from here.
      if (isAppCovered() && bound.id !== "close") return;
      if (bound.enabled.every((flag) => flagsRef.current[flag])) bound.run();
    };
    // Settings and the prompts keep their keys from the document, so the
    // webview's own shortcut would run there. Its undo should, in a field.
    const appKeys = [...resolved].filter(([id]) => id !== "undo" && id !== "redo");
    const handleDialogKey = (event: KeyboardEvent) => {
      const { target } = event;
      if (!(target instanceof Element) || !target.closest(".settings-overlay")) return;
      if (appKeys.some(([, key]) => matchesAccelerator(event, key, platform)))
        event.preventDefault();
    };
    document.addEventListener(KEYBOARD_EVENT.KeyDown, handleKeyDown);
    window.addEventListener(KEYBOARD_EVENT.KeyDown, handleDialogKey, true);
    return () => {
      document.removeEventListener(KEYBOARD_EVENT.KeyDown, handleKeyDown);
      window.removeEventListener(KEYBOARD_EVENT.KeyDown, handleDialogKey, true);
    };
  }, [platform, handlers, overrides]);
}
