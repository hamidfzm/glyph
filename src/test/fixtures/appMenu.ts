import { vi } from "vitest";
import type { AppMenuContextValue } from "@/contexts/AppMenuContext";

/** What a window that draws its own title bar provides (Windows, Linux). */
export function appMenuValue(overrides: Partial<AppMenuContextValue> = {}): AppMenuContextValue {
  return {
    isOpen: false,
    open: vi.fn(),
    close: vi.fn(),
    buttonRef: { current: null },
    ...overrides,
  };
}
