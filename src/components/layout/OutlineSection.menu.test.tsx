import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContextMenu } from "@/components/menu/ContextMenu";
import { useContextMenu } from "@/hooks/useContextMenu";
import { mockEntries, renderSidebar } from "@/test/fixtures/sidebar";
import { OutlineSection } from "./OutlineSection";

const writeText = vi.fn();
Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

const defaultProps = { entries: mockEntries, activeId: "" };

const row = (name: string) => screen.getByRole("button", { name });
const rowsInMenu = () => screen.getAllByRole("menuitem").map((item) => item.textContent);

function rightClick(target: Element, at = { clientX: 120, clientY: 30 }) {
  const event = createEvent.contextMenu(target, at);
  fireEvent(target, event);
  return event;
}

// The app shell's own menu, mounted the way AppShell mounts it. The outline goes
// inside the prose, where only its claim on the event keeps this menu closed.
const viewerActions = {};
function AppMenu({ children }: { children: ReactNode }) {
  const { menu, close } = useContextMenu(viewerActions);
  return (
    <>
      <div className="markdown-body">
        <p>Prose</p>
        {children}
      </div>
      <ContextMenu menu={menu} onClose={close} />
    </>
  );
}

beforeEach(() => {
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.dir = "";
});

describe("OutlineSection context menu", () => {
  it("opens at the cursor and suppresses the native menu", () => {
    render(<OutlineSection {...defaultProps} />);
    expect(rightClick(row("Details")).defaultPrevented).toBe(true);
    expect(screen.getByRole("menu")).toHaveStyle({ left: "120px", top: "30px" });
    expect(rowsInMenu()).toEqual(["Copy link to heading", "Copy heading text"]);
  });

  it("copies the link to the right-clicked heading, not the active one", () => {
    render(<OutlineSection {...defaultProps} activeId="intro" />);
    rightClick(row("Details"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy link to heading" }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith("#details");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("copies the text of the right-clicked heading", () => {
    render(<OutlineSection {...defaultProps} activeId="intro" />);
    rightClick(row("Details"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy heading text" }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith("Details");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  // The sidebar's blur or transform would make it the menu's containing block.
  it("renders the menu outside the panel", () => {
    const { container } = render(<OutlineSection {...defaultProps} />);
    rightClick(row("Details"));
    expect(container).not.toContainElement(screen.getByRole("menu"));
  });

  // React bubbles the portaled menu's events to the drawer that rendered it.
  it("runs an item whose press slipped, instead of dragging the compact drawer", () => {
    const closeCompactPanels = vi.fn();
    renderSidebar({ compact: true, closeCompactPanels });
    rightClick(row("Details"));
    const item = screen.getByRole("menuitem", { name: "Copy heading text" });
    fireEvent.pointerDown(item, { pointerId: 1, button: 0, buttons: 1, clientX: 200 });
    fireEvent.pointerMove(item, { pointerId: 1, buttons: 1, clientX: 180 });
    fireEvent.pointerMove(item, { pointerId: 1, buttons: 1, clientX: 100 });
    fireEvent.pointerUp(item, { pointerId: 1, button: 0, clientX: 100 });
    fireEvent.click(item);
    expect(closeCompactPanels).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledExactlyOnceWith("Details");
  });

  it("drops the menu when its heading leaves the outline, and keeps it dropped", () => {
    const { rerender } = render(<OutlineSection {...defaultProps} />);
    rightClick(row("Details"));
    rerender(<OutlineSection {...defaultProps} entries={[mockEntries[0]]} />);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    rerender(<OutlineSection {...defaultProps} entries={mockEntries.map((e) => ({ ...e }))} />);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  describe("one menu at a time", () => {
    it("opens nothing for a right-click another handler claimed", () => {
      render(<OutlineSection {...defaultProps} />);
      const claim = (e: MouseEvent) => e.preventDefault();
      document.addEventListener("contextmenu", claim, { capture: true });
      rightClick(row("Details"));
      document.removeEventListener("contextmenu", claim, { capture: true });
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    it("moves to the row right-clicked next", () => {
      render(<OutlineSection {...defaultProps} />);
      rightClick(row("Introduction"));
      rightClick(row("Details"), { clientX: 60, clientY: 90 });
      expect(screen.getByRole("menu")).toHaveStyle({ left: "60px", top: "90px" });
      fireEvent.click(screen.getByRole("menuitem", { name: "Copy heading text" }));
      expect(writeText).toHaveBeenCalledExactlyOnceWith("Details");
    });

    it("does not also open the app-wide menu", () => {
      render(
        <AppMenu>
          <OutlineSection {...defaultProps} />
        </AppMenu>,
      );
      rightClick(row("Details"));
      expect(rowsInMenu()).toEqual(["Copy link to heading", "Copy heading text"]);
    });

    // The Menu key raises contextmenu with no mousedown to close the open menu.
    it("replaces the viewer's menu, and is replaced by it, without a mousedown", () => {
      render(
        <AppMenu>
          <OutlineSection {...defaultProps} />
        </AppMenu>,
      );
      rightClick(screen.getByText("Prose"));
      expect(rowsInMenu()).toContain("Select All");
      rightClick(row("Details"), { clientX: 0, clientY: 0 });
      expect(rowsInMenu()).toEqual(["Copy link to heading", "Copy heading text"]);
      rightClick(screen.getByText("Prose"));
      expect(screen.getAllByRole("menu")).toHaveLength(1);
      expect(rowsInMenu()).toContain("Select All");
    });
  });

  describe("keyboard", () => {
    const openFromKeyboard = (name: string) => {
      row(name).focus();
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement,
      ) {
        if (this.getAttribute("role") === "menu") return { width: 200, height: 60 } as DOMRect;
        return { left: 8, right: 248, bottom: 34 } as DOMRect;
      });
      rightClick(row(name), { clientX: 0, clientY: 0 });
    };

    it("opens against the focused row", () => {
      render(<OutlineSection {...defaultProps} />);
      openFromKeyboard("Details");
      expect(screen.getByRole("menu")).toHaveStyle({ left: "8px", top: "34px" });
    });

    it("opens against the row's right edge in a right-to-left locale", () => {
      document.documentElement.dir = "rtl";
      render(<OutlineSection {...defaultProps} />);
      openFromKeyboard("Details");
      expect(screen.getByRole("menu")).toHaveStyle({ left: "48px", top: "34px" });
    });

    it("takes focus into the menu and returns it to the row on Escape", () => {
      render(<OutlineSection {...defaultProps} />);
      openFromKeyboard("Details");
      expect(screen.getByRole("menu", { name: "Details" })).toHaveFocus();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(row("Details")).toHaveFocus();
    });

    it("closes on Tab, with focus back on the row to move on from", () => {
      render(<OutlineSection {...defaultProps} />);
      openFromKeyboard("Details");
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Tab" });
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      expect(row("Details")).toHaveFocus();
    });

    it("returns focus to the row after an item runs", () => {
      render(<OutlineSection {...defaultProps} />);
      openFromKeyboard("Details");
      fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
      const item = screen.getByRole("menuitem", { name: "Copy link to heading" });
      expect(item).toHaveFocus();
      fireEvent.click(item);
      expect(writeText).toHaveBeenCalledExactlyOnceWith("#details");
      expect(row("Details")).toHaveFocus();
    });
  });
});
