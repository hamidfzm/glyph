import { type ComponentProps, lazy, Suspense } from "react";

// Loads the first time a link is hovered, not at startup.
const WikilinkPreviewLazy = lazy(() =>
  import("./WikilinkPreview").then((m) => ({ default: m.WikilinkPreview })),
);

export function WikilinkPreview(props: ComponentProps<typeof WikilinkPreviewLazy>) {
  return (
    <Suspense fallback={null}>
      <WikilinkPreviewLazy {...props} />
    </Suspense>
  );
}
