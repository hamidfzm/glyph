import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsContext } from "@/contexts/SettingsContext";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { ActionBarButton } from "./ActionBarButton";
import { TooltipLayer } from "./TooltipLayer";

function renderButtons(overrides: Record<string, string> = {}) {
  const settings = { ...DEFAULT_SETTINGS, keybindings: { overrides } };
  const context = {
    settings,
    updateSettings: vi.fn(),
    resetSettings: vi.fn(),
    flushSettings: async () => true,
    loaded: true,
  };
  return render(
    <SettingsContext.Provider value={context}>
      <ActionBarButton label="Edit mode" title="Edit" command="toggle-edit" onClick={vi.fn()}>
        <span data-testid="icon" />
      </ActionBarButton>
      <ActionBarButton label="Split" onClick={vi.fn()}>
        <span />
      </ActionBarButton>
      <p>text</p>
      <TooltipLayer />
    </SettingsContext.Provider>,
  );
}

const Labelled = ({ label }: { label?: string }) => (
  <>
    {label && (
      <ActionBarButton label={label} onClick={vi.fn()}>
        <span />
      </ActionBarButton>
    )}
    <TooltipLayer />
  </>
);

const button = (name: string) => screen.getByRole("button", { name });
const tooltip = () => document.querySelector<HTMLElement>(".glyph-tooltip");
const hover = (el: Element, pointerType = "mouse") => fireEvent.pointerOver(el, { pointerType });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("TooltipLayer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the label and the command's shortcut after a moment", () => {
    renderButtons();
    hover(screen.getByTestId("icon"));
    wait(400);
    expect(tooltip()).toBeNull();
    wait(100);
    expect(tooltip()).toHaveTextContent(/^Edit⌘E$/);
    expect(tooltip()).not.toHaveAttribute("data-instant");
    // The button names itself; the tooltip only repeats it.
    expect(tooltip()).toHaveAttribute("aria-hidden", "true");
  });

  it("stays off the title row, which has the window's buttons", () => {
    const { container } = renderButtons();
    container.className = "window-bar";
    container.getBoundingClientRect = () => new DOMRect(0, 0, 900, 40);
    hover(button("Split"));
    wait(500);
    expect(tooltip()?.style.top).toBe("46px");
  });

  it("shows a rebound shortcut", () => {
    renderButtons({ "toggle-edit": "CmdOrCtrl+Shift+M" });
    hover(button("Edit mode"));
    wait(500);
    expect(tooltip()?.querySelector("kbd")).toHaveTextContent("⌘⇧M");
  });

  it("shows no shortcut for a button whose command has none", () => {
    renderButtons();
    hover(button("Split"));
    wait(500);
    expect(tooltip()).toHaveTextContent(/^Split$/);
  });

  it("does not wait again when moving on to the next button", () => {
    renderButtons();
    hover(button("Edit mode"));
    wait(500);
    hover(button("Split"));
    wait(0);
    expect(tooltip()).toHaveTextContent("Split");
    expect(tooltip()).toHaveAttribute("data-instant");
  });

  it("waits again once the pointer has rested elsewhere", () => {
    renderButtons();
    hover(button("Edit mode"));
    wait(500);
    hover(screen.getByText("text"));
    expect(tooltip()).toBeNull();
    wait(400);
    hover(button("Split"));
    wait(400);
    expect(tooltip()).toBeNull();
  });

  it("goes when the pointer leaves the window", () => {
    renderButtons();
    hover(button("Edit mode"));
    wait(500);
    fireEvent.pointerOut(button("Edit mode"), { relatedTarget: screen.getByTestId("icon") });
    expect(tooltip()).not.toBeNull();
    fireEvent.pointerOut(button("Edit mode"));
    expect(tooltip()).toBeNull();
  });

  it("stays away on touch", () => {
    renderButtons();
    hover(button("Edit mode"), "touch");
    wait(1000);
    expect(tooltip()).toBeNull();
  });

  it("goes on a press, and stays away while the pointer rests on the button", () => {
    renderButtons();
    hover(button("Edit mode"));
    wait(500);
    fireEvent.pointerDown(button("Edit mode"));
    expect(tooltip()).toBeNull();
    hover(screen.getByTestId("icon"));
    wait(1000);
    expect(tooltip()).toBeNull();
  });

  it("shows at once on keyboard focus, and Escape puts it away", () => {
    renderButtons();
    fireEvent.keyDown(document.body, { key: "Tab" });
    act(() => button("Edit mode").focus());
    expect(tooltip()).toHaveTextContent("Edit");
    expect(tooltip()).toHaveAttribute("data-instant");
    fireEvent.keyDown(button("Edit mode"), { key: "Escape" });
    expect(tooltip()).toBeNull();
  });

  it.each(["Unfollow", undefined])("goes when its button's label becomes %s", async (label) => {
    const { rerender } = render(<Labelled label="Follow" />);
    hover(button("Follow"));
    wait(500);
    expect(tooltip()).toHaveTextContent("Follow");

    await act(async () => rerender(<Labelled label={label} />));
    expect(tooltip()).toBeNull();
  });

  it("is placed by its button", () => {
    renderButtons();
    button("Edit mode").getBoundingClientRect = () => new DOMRect(200, 20, 30, 30);
    hover(button("Edit mode"));
    wait(500);
    expect(tooltip()).toHaveStyle({ left: "215px", top: "56px" });
  });
});
