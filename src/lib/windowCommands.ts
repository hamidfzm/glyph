import { getCurrentWindow } from "@tauri-apps/api/window";

// What the native title bar did. Closing asks: `useWindowClose` takes the
// request and saves first.
export const closeWindow = () => void getCurrentWindow().close();
export const minimizeWindow = () => void getCurrentWindow().minimize();
export const toggleMaximizeWindow = () => void getCurrentWindow().toggleMaximize();
