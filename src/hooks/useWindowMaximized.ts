import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { subscribe } from "@/lib/tauriEvent";

/** Whether the window is maximized, however it got there: the button, a double
 *  click, a drag to the screen's edge or a system shortcut. */
export function useWindowMaximized(): boolean {
  const [isMaximized, setMaximized] = useState(false);

  useEffect(() => {
    let isDisposed = false;
    const read = async () => {
      const maximized = await getCurrentWindow().isMaximized();
      if (!isDisposed) setMaximized(maximized);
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
  }, []);

  return isMaximized;
}
