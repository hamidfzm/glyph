import { fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppSurfaces, appServices } from "@/test/appServices";
import { CanvasEdgeLabelEditor } from "./CanvasEdgeLabelEditor";
import { boardRenderer } from "./testHost";

const render = boardRenderer(appServices, AppSurfaces);

function setup(over: Partial<React.ComponentProps<typeof CanvasEdgeLabelEditor>> = {}) {
  const onCommit = vi.fn();
  const onCancel = vi.fn();
  const onParentPointerDown = vi.fn();
  const { container, unmount } = render(
    <div onPointerDown={onParentPointerDown}>
      <CanvasEdgeLabelEditor
        at={{ x: 120, y: 80 }}
        initial="old"
        onCommit={onCommit}
        onResume={() => {}}
        onCancel={onCancel}
        {...over}
      />
    </div>,
  );
  const input = container.querySelector(".glyph-canvas-edge-label-editor") as HTMLInputElement;
  return { unmount, input, onCommit, onCancel, onParentPointerDown };
}

describe("CanvasEdgeLabelEditor", () => {
  it("commits only once when blur follows an Enter commit", () => {
    const { input, onCommit } = setup();
    fireEvent.change(input, { target: { value: "done" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("done");
  });

  it("keeps pointer presses inside the input from reaching the stage", () => {
    const { input, onParentPointerDown } = setup();
    fireEvent.pointerDown(input);
    expect(onParentPointerDown).not.toHaveBeenCalled();
  });

  it("cancels on Escape without committing", () => {
    const { input, onCommit, onCancel } = setup();
    expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(false);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("stays closed when the focus comes back after Escape", () => {
    const onResume = vi.fn();
    const { input } = setup({ onResume });
    fireEvent.keyDown(input, { key: "Escape" });
    onResume.mockClear();
    fireEvent.focus(input);
    expect(onResume).not.toHaveBeenCalled();
  });

  it("commits the pending value when unmounted without blur", () => {
    const { unmount, input, onCommit } = setup();
    fireEvent.change(input, { target: { value: "pending" } });
    unmount();
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("pending");
  });
});
