import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Lightbox } from "@/components/markdown/Lightbox";
import { PromptModal } from "@/components/modals/PromptModal";
import { PluginOverlayLayer } from "@/components/plugins/PluginOverlayLayer";
import { useModalFocus } from "@/hooks/useModalFocus";
import type { OpenOverlay } from "@/lib/plugins/overlays";
import { coverApp, isAppCovered, isSettingsCovered } from "./appCover";

vi.mock("@/hooks/useWindowFullscreen", () => ({ useWindowFullscreen: vi.fn() }));

function SettingsLike({ open }: { open: boolean }) {
  const { ref, onKeyDown } = useModalFocus(open, vi.fn());
  return <div ref={ref} role="dialog" aria-modal="true" tabIndex={-1} onKeyDown={onKeyDown} />;
}

const overlay = {
  id: "test:drawing",
  label: "Drawing",
  mount: vi.fn(),
  close: vi.fn(),
} as unknown as OpenOverlay;
const image = { kind: "image" as const, src: "a.png", alt: "" };

describe("appCover", () => {
  it("is covered by Settings until it starts to close", () => {
    const { rerender } = render(<SettingsLike open />);
    expect([isAppCovered(), isSettingsCovered()]).toEqual([true, false]);
    rerender(<SettingsLike open={false} />);
    expect(isAppCovered()).toBe(false);
  });

  it("is no longer covered once Settings unmounts while open", () => {
    render(<SettingsLike open />).unmount();
    expect(isAppCovered()).toBe(false);
  });

  it.each([
    [
      "a prompt",
      <PromptModal key="p" title="Title" onCancel={vi.fn()} actions={null}>
        text
      </PromptModal>,
    ],
    ["a plugin overlay", <PluginOverlayLayer key="o" overlay={overlay} />],
    [
      "the image viewer",
      <Lightbox key="l" items={[image]} index={0} onIndexChange={vi.fn()} onClose={vi.fn()} />,
    ],
  ])("is covered by %s, Settings included, while it is open", (_name, surface) => {
    const { unmount } = render(surface);
    expect([isAppCovered(), isSettingsCovered()]).toEqual([true, true]);
    unmount();
    expect([isAppCovered(), isSettingsCovered()]).toEqual([false, false]);
  });
});

describe("undo while a dialog is open", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  /** Whether the browser goes on to change `target`, as it does unless cancelled. */
  function undoReaches(target: HTMLElement, inputType = "historyUndo") {
    const heard = vi.fn();
    target.addEventListener("beforeinput", heard);
    const event = new InputEvent("beforeinput", { inputType, bubbles: true, cancelable: true });
    const isAllowed = target.dispatchEvent(event);
    expect(heard).toHaveBeenCalledTimes(isAllowed ? 1 : 0);
    return isAllowed;
  }

  it("reaches only what has focus: not the document, nor a dialog under a prompt", () => {
    document.body.innerHTML = '<div id="document"></div><input id="field" /><button></button>';
    const editor = document.querySelector("#document") as HTMLElement;
    const field = document.querySelector("#field") as HTMLElement;
    field.focus();
    expect(undoReaches(editor)).toBe(true);

    const uncover = coverApp("settings");
    expect(undoReaches(editor)).toBe(false);
    expect(undoReaches(editor, "historyRedo")).toBe(false);
    expect(undoReaches(editor, "insertText")).toBe(true);
    expect(undoReaches(field)).toBe(true);
    document.querySelector("button")?.focus();
    expect(undoReaches(field)).toBe(false);
    uncover();
    expect(undoReaches(editor)).toBe(true);
  });
});
