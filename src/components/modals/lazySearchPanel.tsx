import { type ComponentProps, lazy, Suspense, useState } from "react";

// The workspace search panel loads on its first open, and stays mounted after:
// a jump to a hit outlives the closed panel.
const SearchPanelLazy = lazy(() =>
  import("./SearchPanel").then((m) => ({ default: m.SearchPanel })),
);

export function SearchPanel(props: ComponentProps<typeof SearchPanelLazy>) {
  const [wasOpened, setWasOpened] = useState(props.open);
  if (props.open && !wasOpened) setWasOpened(true);
  if (!wasOpened) return null;
  return (
    <Suspense fallback={null}>
      <SearchPanelLazy {...props} />
    </Suspense>
  );
}
