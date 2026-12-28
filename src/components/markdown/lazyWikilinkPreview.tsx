import { type ComponentProps, lazy, Suspense } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";

// Loads the first time a link is hovered, not at startup.
const WikilinkPreviewLazy = lazy(() =>
  import("./WikilinkPreview").then((m) => ({ default: m.WikilinkPreview })),
);

export function WikilinkPreview(props: ComponentProps<typeof WikilinkPreviewLazy>) {
  return (
    <ErrorBoundary fallback={null}>
      <Suspense fallback={null}>
        <WikilinkPreviewLazy {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}
