import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppMenu } from "@/components/menu/lazyAppMenu";
import { useAppMenuKeys } from "@/hooks/useAppMenuKeys";
import type { MenuEventHandlers } from "@/hooks/useMenuEvents";
import type { MenuFlags } from "@/lib/appMenu";
import type { ContextMenuPoint } from "@/lib/contextMenuPoint";
import { type HeldFocus, holdFocus } from "@/lib/holdFocus";
import { isRtl } from "@/lib/locales";
import { currentPlatform, hasInAppTitleBar } from "@/lib/platform";
import type { ExporterContribution } from "@/lib/plugins/types";
import { AppMenuContext } from "./AppMenuContext";

interface AppMenuProviderProps {
  flags: MenuFlags;
  handlers: MenuEventHandlers;
  openPalette: () => void;
  runPluginExporter: (exporter: ExporterContribution) => void;
  children: ReactNode;
}

const GAP = 6;

/** Holds the app menu on the platforms whose windows have no menu bar. */
export function AppMenuProvider({ children, ...menuProps }: AppMenuProviderProps) {
  const isEnabled = hasInAppTitleBar(currentPlatform());
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useState<({ point: ContextMenuPoint } & HeldFocus) | null>(null);

  const open = useCallback(() => {
    // Before the menu is there: it loads on its first opening, and an input
    // method would go on composing into the document.
    const held = holdFocus();
    const button = buttonRef.current?.getBoundingClientRect();
    const alignRight = isRtl();
    const x = button ? (alignRight ? button.right : button.left) : 0;
    setOpened({
      point: { x, y: (button?.bottom ?? 0) + GAP, alignRight },
      ...held,
    });
  }, []);
  const close = useCallback(() => {
    setOpened(null);
    // Unless a command, or a press elsewhere, has moved it on.
    const active = document.activeElement;
    if (active === document.body || active?.closest('[role="menu"]')) opened?.restoreFocus();
  }, [opened]);
  const isOpen = opened !== null;
  useAppMenuKeys({ isEnabled, isOpen, open, close });

  const value = useMemo(
    () => (isEnabled ? { isOpen, open, close, buttonRef } : null),
    [isEnabled, isOpen, open, close],
  );

  return (
    <AppMenuContext.Provider value={value}>
      {children}
      {opened && (
        <ErrorBoundary fallback={null} onError={close}>
          <AppMenu {...opened} {...menuProps} onClose={close} />
        </ErrorBoundary>
      )}
    </AppMenuContext.Provider>
  );
}
