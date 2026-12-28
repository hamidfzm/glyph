import { type ComponentProps, lazy, Suspense } from "react";

// Most sessions never search the whole workspace, so the view stays out of the
// startup bundle and loads the first time it opens.
const WorkspaceSearchLazy = lazy(() =>
  import("./WorkspaceSearch").then((m) => ({ default: m.WorkspaceSearch })),
);

export function WorkspaceSearch(props: ComponentProps<typeof WorkspaceSearchLazy>) {
  return (
    <Suspense fallback={null}>
      <WorkspaceSearchLazy {...props} />
    </Suspense>
  );
}
