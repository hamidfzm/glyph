import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppMenu } from "@/components/menu/lazyAppMenu";
import { useAppMenuKeys } from "@/hooks/useAppMenuKeys";
import type { MenuEventHandlers } from "@/hooks/useMenuEvents";
import type { MenuFlags } from "@/lib/appMenu";
import type { ContextMenuPoint } from "@/lib/contextMenuPoint";
import { isRtl } from "@/lib/locales";
import { currentPlatform, hasInAppTitleBar } from "@/lib/platform";
import type { ExporterContribution } from "@/lib/plugins/types";
import { restoreFocus } from "@/lib/restoreFocus";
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
  const markRef = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useState<{ point: ContextMenuPoint; trigger: HTMLElement } | null>(
    null,
  );

  const open = useCallback(() => {
    // What the Edit commands act on, and where focus returns.
    const trigger = document.activeElement as HTMLElement;
    // The menu loads on its first opening, and an input method would go on
    // composing into the document until it is there.
    trigger.blur();
    const mark = markRef.current?.getBoundingClientRect();
    const alignRight = isRtl();
    const x = mark ? (alignRight ? mark.right : mark.left) : 0;
    setOpened({
      point: { x, y: (mark?.bottom ?? 0) + GAP, alignRight },
      trigger,
    });
  }, []);
  const close = useCallback(() => {
    setOpened(null);
    // An open menu hands the focus back itself; one that never came did not take it.
    if (opened && document.activeElement === document.body) restoreFocus(opened.trigger);
  }, [opened]);
  const isOpen = opened !== null;
  useAppMenuKeys({ isEnabled, isOpen, open, close });

  const value = useMemo(
    () => (isEnabled ? { isOpen, open, close, markRef } : null),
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
