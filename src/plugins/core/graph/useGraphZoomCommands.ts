import { useEffect, useRef } from "react";
import type { Viewport } from "./graphCanvas";
import type { GraphCameraApi } from "./useGraphCamera";

// Zoom factor per Zoom In / Zoom Out command (keyboard / menu).
const HOTKEY_ZOOM_FACTOR = 1.2;

interface ZoomHandlers {
  zoomIn: () => void;
  zoomOut: () => void;
  zoomReset: () => void;
}

/** Where the tab's zoom commands find the mounted graph view; null while none is. */
export interface ZoomTarget {
  current: ZoomHandlers | null;
}

interface UseGraphZoomCommandsOptions {
  zoomTarget: ZoomTarget;
  camera: GraphCameraApi;
  viewport: Viewport;
  /** Switch the view from auto-fit to the user's own camera. */
  takeManualControl: () => void;
  /** Re-frame the graph and return it to auto-fit (the Reset view action). */
  refit: () => void;
}

/**
 * Routes the Zoom In/Out/Actual-Size commands to the graph camera while the
 * graph is mounted, anchored on the viewport centre. Wheel zoom is wired
 * separately in `useGraphPointer`. The handlers read the latest camera and
 * viewport through a ref, so the target is set once per mount rather than on
 * every camera frame.
 */
export function useGraphZoomCommands({
  zoomTarget,
  camera,
  viewport,
  takeManualControl,
  refit,
}: UseGraphZoomCommandsOptions): void {
  const latestRef = useRef({ camera, viewport, takeManualControl, refit });
  latestRef.current = { camera, viewport, takeManualControl, refit };

  useEffect(() => {
    const zoomCenter = (factor: number) => {
      const latest = latestRef.current;
      latest.takeManualControl();
      latest.camera.zoomAt(
        latest.viewport.width / 2,
        latest.viewport.height / 2,
        factor,
        latest.viewport,
      );
    };
    const handlers: ZoomHandlers = {
      zoomIn: () => zoomCenter(HOTKEY_ZOOM_FACTOR),
      zoomOut: () => zoomCenter(1 / HOTKEY_ZOOM_FACTOR),
      zoomReset: () => latestRef.current.refit(),
    };
    zoomTarget.current = handlers;
    return () => {
      // The app empties the plugin's root some time after closing the tab, so a
      // view mounted since may already hold the target.
      if (zoomTarget.current === handlers) zoomTarget.current = null;
    };
  }, [zoomTarget]);
}
