import { type ComponentProps, lazy, Suspense, useRef } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useFocusInside } from "@/hooks/useFocusInside";
import { useHeldFocus } from "@/hooks/useHeldFocus";
import { LightboxLoading } from "./LightboxLoading";

// Kept out of the startup bundle: it opens on a click. One that fails to load
// closes, and leaves the document up.
const LightboxLazy = lazy(() => import("./Lightbox").then((m) => ({ default: m.Lightbox })));

export function Lightbox(props: ComponentProps<typeof LightboxLazy>) {
  const loadingRef = useRef<HTMLDivElement>(null);
  // Held here and not in the stand-in, which is gone before the viewer closes and
  // the focus goes back to where it was.
  useHeldFocus(true, () => loadingRef.current);
  useFocusInside(loadingRef);
  return (
    <ErrorBoundary fallback={null} onError={props.onClose}>
      <Suspense fallback={<LightboxLoading ref={loadingRef} onClose={props.onClose} />}>
        <LightboxLazy {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}
