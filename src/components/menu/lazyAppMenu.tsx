import { type ComponentProps, lazy, Suspense } from "react";

// The menu's definition and everything that fills it in load the first time it
// is opened, not at startup.
const AppMenuLazy = lazy(() => import("./AppMenu").then((m) => ({ default: m.AppMenu })));

export function AppMenu(props: ComponentProps<typeof AppMenuLazy>) {
  return (
    <Suspense fallback={null}>
      <AppMenuLazy {...props} />
    </Suspense>
  );
}
