import { type ComponentProps, lazy, Suspense, useLayoutEffect, useRef } from "react";
import { moveFocus } from "@/lib/takeFocus";

// Most sessions never search the whole workspace, so the view stays out of the
// startup bundle and loads the first time it opens.
const WorkspaceSearchLazy = lazy(() =>
  import("./WorkspaceSearch").then((m) => ({ default: m.WorkspaceSearch })),
);

// Holds the focus for the query field while that loads. The palette and focus
// mode give the focus back to the editor when nothing else has it, and what was
// typed next went into the document.
function WorkspaceSearchLoading({ focusWanted }: { focusWanted: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (focusWanted) moveFocus(ref.current);
  }, [focusWanted]);
  return <div ref={ref} tabIndex={-1} aria-busy="true" />;
}

export function WorkspaceSearch(props: ComponentProps<typeof WorkspaceSearchLazy>) {
  return (
    <Suspense fallback={<WorkspaceSearchLoading focusWanted={props.search.focusWanted} />}>
      <WorkspaceSearchLazy {...props} />
    </Suspense>
  );
}
