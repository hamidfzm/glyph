import { type ComponentProps, lazy, Suspense } from "react";

// Shown only when a rename or move touches other files' links, so it stays out
// of the startup bundle. Nothing is written before the prompt is answered.
const RelinkConfirmModalLazy = lazy(() =>
  import("./RelinkConfirmModal").then((m) => ({ default: m.RelinkConfirmModal })),
);

export function RelinkConfirmModal(props: ComponentProps<typeof RelinkConfirmModalLazy>) {
  return (
    <Suspense fallback={null}>
      <RelinkConfirmModalLazy {...props} />
    </Suspense>
  );
}
