import { lazy, Suspense } from "react";

// Kept out of the startup bundle: a tooltip is never on the first screen.
const TooltipLayerLazy = lazy(() =>
  import("./TooltipLayer").then((m) => ({ default: m.TooltipLayer })),
);

export function TooltipLayer() {
  return (
    <Suspense fallback={null}>
      <TooltipLayerLazy />
    </Suspense>
  );
}
