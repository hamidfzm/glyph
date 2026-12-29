import { useEffect } from "react";
import type { Platform } from "@/hooks/usePlatform";
import { useSettings } from "@/hooks/useSettings";
import { matchesAccelerator } from "@/lib/accelerator";
import { isAppCovered } from "@/lib/appCover";
import { isTextField } from "@/lib/editableTarget";
import { resolveBindings } from "@/lib/keybindings";
import { KEYBOARD_EVENT } from "@/lib/keyboard";
import { isMac } from "@/lib/platform";
import { isEditableViewField } from "@/lib/plugins/documentViews";

interface UseDocumentUndoRedoOptions {
  activeTabId: string | null;
  platform: Platform;
  onUndo: (tabId: string) => void;
  onRedo: (tabId: string) => void;
}

// Global keyboard shortcut for programmatic-edit undo/redo (task toggles,
// future rename refactors). The undo/redo bindings come from the resolved
// keybindings (remappable in Settings → Hotkeys). CodeMirror keeps its own
// history for typed input, as does any other text field (the search, the
// palette, the chat, a plugin's editable view); we defer to it whenever focus
// is inside one.
export function useDocumentUndoRedo({
  activeTabId,
  platform,
  onUndo,
  onRedo,
}: UseDocumentUndoRedoOptions) {
  const { settings } = useSettings();
  const overrides = settings.keybindings.overrides;

  useEffect(() => {
    const resolved = resolveBindings(overrides);
    const undoAccel = resolved.get("undo");
    const redoAccel = resolved.get("redo");

    const handleKeyDown = (event: KeyboardEvent) => {
      const isUndo = !!undoAccel && matchesAccelerator(event, undoAccel, platform);
      // Ctrl+Y is the Windows/Linux redo convention; keep it working alongside
      // the (remappable) primary redo binding.
      const isLegacyRedoY =
        !isMac(platform) &&
        event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        event.code === "KeyY";
      const isRedo =
        !isUndo &&
        ((!!redoAccel && matchesAccelerator(event, redoAccel, platform)) || isLegacyRedoY);
      if (!isUndo && !isRedo) return;
      const target = event.target as Element | null;
      if (target?.closest(".cm-editor") || isTextField(target)) return;
      if (target && isEditableViewField(target)) return;
      // What covers the document has its own keys (a drawing editor's undo),
      // and undoing the hidden document would write to disk.
      if (isAppCovered()) return;
      if (!activeTabId) return;
      event.preventDefault();
      if (isUndo) onUndo(activeTabId);
      else onRedo(activeTabId);
    };
    document.addEventListener(KEYBOARD_EVENT.KeyDown, handleKeyDown);
    return () => document.removeEventListener(KEYBOARD_EVENT.KeyDown, handleKeyDown);
  }, [activeTabId, platform, onUndo, onRedo, overrides]);
}
