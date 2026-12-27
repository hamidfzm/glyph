import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { subscribe } from "@/lib/tauriEvent";

/** Whether the window is maximized or fullscreen, however it got there: a
 *  button, a double click, a drag to the screen's edge or a system shortcut. */
export function useWindowState(query: "isMaximized" | "isFullscreen"): boolean {
  const [isOn, setOn] = useState(false);

  useEffect(() => {
    let isDisposed = false;
    const read = async () => {
      const value = await getCurrentWindow()[query]();
      if (!isDisposed) setOn(value);
    };
    const refresh = () => {
      read().catch((err) => console.error("Failed to read the window's state:", err));
    };
    refresh();
    const unsubscribe = subscribe("tauri://resize", refresh);
    return () => {
      isDisposed = true;
      unsubscribe();
    };
  }, [query]);

  return isOn;
}
