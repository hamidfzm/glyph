import { platform } from "@tauri-apps/plugin-os";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppMenuButton } from "@/components/layout/AppMenuButton";
import { AppMenu } from "@/components/menu/lazyAppMenu";
import type { MenuEventHandlers } from "@/hooks/useMenuEvents";
import type { MenuFlags } from "@/lib/appMenu";
import { AppMenuProvider } from "./AppMenuProvider";

// Renders nothing, as while the menu's code is still on its way.
vi.mock("@/components/menu/lazyAppMenu", () => ({ AppMenu: vi.fn(() => null) }));

const button = () => screen.getByRole("button", { name: "Glyph menu" });

const onBlur = vi.fn();

function openFromField() {
  render(
    <AppMenuProvider
      flags={{} as MenuFlags}
      handlers={{} as MenuEventHandlers}
      openPalette={vi.fn()}
      runPluginExporter={vi.fn()}
    >
      <AppMenuButton />
      <p>Some text</p>
      <input aria-label="field" onBlur={onBlur} />
    </AppMenuProvider>,
  );
  const field = screen.getByLabelText("field");
  field.focus();
  fireEvent.keyDown(field, { key: "F10" });
  return field;
}

beforeEach(() => {
  vi.mocked(platform).mockReturnValue("windows");
});
afterEach(() => {
  vi.mocked(platform).mockReturnValue("macos");
});

it.each([
  ["Escape", () => fireEvent.keyDown(document.body, { key: "Escape" })],
  [
    "a second press of the button",
    () => {
      fireEvent.pointerDown(button());
      fireEvent.click(button());
    },
  ],
])("takes the focus while the menu loads, and %s gives it back", (_name, cancel) => {
  const field = openFromField();
  expect(button()).toHaveAttribute("aria-expanded", "true");
  // An input method would go on composing into a field that kept it.
  expect(field).not.toHaveFocus();

  cancel();
  expect(button()).toHaveAttribute("aria-expanded", "false");
  expect(field).toHaveFocus();
});

it("does not count as leaving a field that finishes when it is left", () => {
  onBlur.mockClear();
  const field = openFromField();
  expect(field).not.toHaveFocus();
  expect(onBlur).not.toHaveBeenCalled();

  fireEvent.keyDown(document.body, { key: "Escape" });
  field.blur();
  expect(onBlur).toHaveBeenCalledOnce();
});

it("gives back the text selected in the page, which WebKit drops", () => {
  openFromField();
  fireEvent.keyDown(document.body, { key: "Escape" });
  screen.getByLabelText("field").blur();
  const selection = document.getSelection() as Selection;
  selection.selectAllChildren(screen.getByText("Some text"));

  fireEvent.keyDown(document.body, { key: "F10" });
  selection.removeAllRanges();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(selection.toString()).toBe("Some text");
});

it("closes a menu that failed to load, and leaves the window as it was", () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(AppMenu).mockImplementation(() => {
    throw new Error("no such chunk");
  });
  const field = openFromField();
  consoleError.mockRestore();
  expect(button()).toHaveAttribute("aria-expanded", "false");
  expect(field).toHaveFocus();
});
