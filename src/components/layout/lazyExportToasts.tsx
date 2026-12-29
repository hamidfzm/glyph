import { type ComponentProps, lazy, Suspense } from "react";

// Kept out of the startup bundle: they show once something is exported.
const ExportToastsLazy = lazy(() =>
  import("./ExportToasts").then((m) => ({ default: m.ExportToasts })),
);

export function ExportToasts(props: ComponentProps<typeof ExportToastsLazy>) {
  if (!props.exporting && !props.siteProgress && !props.notice) return null;
  return (
    <Suspense fallback={null}>
      <ExportToastsLazy {...props} />
    </Suspense>
  );
}
