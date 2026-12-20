import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CAMERA } from "./graphCanvas";
import { useGraphZoomCommands, type ZoomTarget } from "./useGraphZoomCommands";

const VIEWPORT = { width: 800, height: 600 };

/** One mounted graph view's worth of zoom wiring, on `zoomTarget`. */
function setup(zoomTarget: ZoomTarget = { current: null }) {
  const camera = { camera: DEFAULT_CAMERA, pan: vi.fn(), zoomAt: vi.fn(), set: vi.fn() };
  const takeManualControl = vi.fn();
  const refit = vi.fn();
  const view = renderHook(
    ({ viewport }) =>
      useGraphZoomCommands({ zoomTarget, camera, viewport, takeManualControl, refit }),
    { initialProps: { viewport: VIEWPORT } },
  );
  return { view, zoomTarget, camera, takeManualControl, refit };
}

describe("useGraphZoomCommands", () => {
  it("zooms in and out around the viewport centre, taking the camera from auto-fit", () => {
    const { zoomTarget, camera, takeManualControl } = setup();

    zoomTarget.current?.zoomIn();
    expect(takeManualControl).toHaveBeenCalledOnce();
    expect(camera.zoomAt).toHaveBeenLastCalledWith(400, 300, 1.2, VIEWPORT);

    zoomTarget.current?.zoomOut();
    expect(takeManualControl).toHaveBeenCalledTimes(2);
    expect(camera.zoomAt).toHaveBeenLastCalledWith(400, 300, 1 / 1.2, VIEWPORT);
  });

  it("re-fits the graph on reset, leaving the camera alone", () => {
    const { zoomTarget, camera, takeManualControl, refit } = setup();

    zoomTarget.current?.zoomReset();
    expect(refit).toHaveBeenCalledOnce();
    expect(takeManualControl).not.toHaveBeenCalled();
    expect(camera.zoomAt).not.toHaveBeenCalled();
  });

  it("zooms around the viewport as it is now, with the handlers it first set", () => {
    const { view, zoomTarget, camera } = setup();
    const handlers = zoomTarget.current;

    const resized = { width: 1000, height: 400 };
    view.rerender({ viewport: resized });
    expect(zoomTarget.current).toBe(handlers);

    zoomTarget.current?.zoomIn();
    expect(camera.zoomAt).toHaveBeenLastCalledWith(500, 200, 1.2, resized);
  });

  it("gives the target up when the view unmounts", () => {
    const { view, zoomTarget } = setup();
    expect(zoomTarget.current).not.toBeNull();

    view.unmount();
    expect(zoomTarget.current).toBeNull();
  });

  it("leaves the target to a view mounted since", () => {
    const zoomTarget: ZoomTarget = { current: null };
    const closed = setup(zoomTarget);
    const reopened = setup(zoomTarget);

    // The closed tab's view unmounts late, after its replacement took the target.
    closed.view.unmount();
    zoomTarget.current?.zoomIn();
    expect(reopened.camera.zoomAt).toHaveBeenCalledOnce();
    expect(closed.camera.zoomAt).not.toHaveBeenCalled();

    reopened.view.unmount();
    expect(zoomTarget.current).toBeNull();
  });
});
