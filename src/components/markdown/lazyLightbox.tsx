import { type ComponentProps, lazy, Suspense } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { LightboxLoading } from "./LightboxLoading";

// Kept out of the startup bundle: it opens on a click. One that fails to load
// closes, and leaves the document up.
const LightboxLazy = lazy(() => import("./Lightbox").then((m) => ({ default: m.Lightbox })));

export function Lightbox(props: ComponentProps<typeof LightboxLazy>) {
  return (
    <ErrorBoundary fallback={null} onError={props.onClose}>
      <Suspense fallback={<LightboxLoading onClose={props.onClose} />}>
        <LightboxLazy {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}
