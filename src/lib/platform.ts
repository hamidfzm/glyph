import { platform as detectPlatform } from "@tauri-apps/plugin-os";
import type { Platform } from "@/hooks/usePlatform";

const KNOWN_PLATFORMS: readonly Platform[] = ["macos", "windows", "linux", "android", "ios"];

/** Detect and narrow to Glyph's `Platform` union; `"unknown"` when the OS
 *  plugin is unavailable (tests, plain browsers) or reports something else. */
export function currentPlatform(): Platform {
  try {
    const detected = detectPlatform();
    return (KNOWN_PLATFORMS as readonly string[]).includes(detected)
      ? (detected as Platform)
      : "unknown";
  } catch {
    return "unknown";
  }
}

export function isMac(platform: Platform): boolean {
  return platform === "macos";
}

export function isMobile(platform: Platform): boolean {
  return platform === "android" || platform === "ios";
}

/** Whether Glyph draws the window's title bar and menu itself. macOS supplies
 *  both, and is the only platform where the native menu exists to talk to. */
export function hasInAppTitleBar(platform: Platform): boolean {
  return platform === "windows" || platform === "linux";
}

/** Synchronous mobile check for code that runs before `usePlatform` settles. */
export function isMobilePlatform(): boolean {
  return isMobile(currentPlatform());
}

/** The i18n context that words a Trash message for the platform: Windows says
 *  Recycle Bin, and mobile has no Trash to send a deleted note to. */
export function trashContext(platform: Platform): "windows" | "mobile" | undefined {
  if (platform === "windows") return "windows";
  return isMobile(platform) ? "mobile" : undefined;
}

export function modKey(platform: Platform): string {
  return isMac(platform) ? "⌘" : "Ctrl";
}
