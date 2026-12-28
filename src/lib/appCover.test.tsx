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

describe("undo while something else has the keyboard", () => {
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

  it("reaches the dialog or popup that has focus, not the document nor a dialog under a prompt", () => {
    document.body.innerHTML = `
      <div id="document"></div>
      <div aria-modal="true"><input id="field" /><button>Switch</button></div>
      <div aria-modal="true"><button id="prompt">Save</button></div>
      <input id="popup" />`;
    const find = (selector: string) => document.querySelector(selector) as HTMLElement;
    expect(undoReaches(find("#document"))).toBe(true);

    const uncover = coverApp("settings");
    expect(undoReaches(find("#document"))).toBe(false);
    expect(undoReaches(find("#document"), "historyRedo")).toBe(false);
    expect(undoReaches(find("#document"), "insertText")).toBe(true);
    find("button").focus();
    expect(undoReaches(find("#field"))).toBe(true);
    expect(undoReaches(find("#popup"))).toBe(false);
    find("#popup").focus();
    expect(undoReaches(find("#popup"))).toBe(true);

    find("#prompt").focus();
    expect(undoReaches(find("#field"))).toBe(false);
    uncover();
    expect(undoReaches(find("#document"))).toBe(true);
  });

  it("stops at the text field that has focus with no dialog open", () => {
    document.body.innerHTML = `<div id="document"></div><input /><button>Files</button>`;
    const find = (selector: string) => document.querySelector(selector) as HTMLElement;
    find("input").focus();
    expect(undoReaches(find("#document"))).toBe(false);
    expect(undoReaches(find("input"))).toBe(true);
    find("button").focus();
    expect(undoReaches(find("#document"))).toBe(true);
  });
});
