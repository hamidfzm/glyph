import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ContextMenuItem } from "@/lib/contextMenuItems";
import { ContextMenu, type ContextMenuModel } from "./ContextMenu";

function menu(items: ContextMenuItem[]) {
  return { x: 10, y: 20, items };
}

describe("ContextMenu", () => {
  it("renders nothing when there is no menu", () => {
    const { container } = render(<ContextMenu menu={null} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it("runs an action and closes on click", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <ContextMenu
        menu={menu([{ kind: "action", label: "Open File…", onSelect }])}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole("menuitem", { name: "Open File…" }));
    expect(onSelect).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("stays off a printed page", () => {
    render(
      <ContextMenu
        menu={menu([{ kind: "action", label: "Copy", onSelect: vi.fn() }])}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("menu")).toHaveAttribute("data-print-hide", "true");
  });

  it("renders separators between groups", () => {
    render(
      <ContextMenu
        menu={menu([
          { kind: "action", label: "Select All", onSelect: vi.fn() },
          { kind: "separator" },
          { kind: "action", label: "Open File…", onSelect: vi.fn() },
        ])}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("separator")).toBeInTheDocument();
  });

  it("closes on Escape but ignores other keys", () => {
    const onClose = vi.fn();
    render(
      <ContextMenu
        menu={menu([{ kind: "action", label: "Open File…", onSelect: vi.fn() }])}
        onClose={onClose}
      />,
    );
    fireEvent.keyDown(window, { key: "a" });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("claims the Escape it closes on, so what it opened over stays open", () => {
    const onEscapeBehind = vi.fn();
    window.addEventListener("keydown", onEscapeBehind);
    render(
      <ContextMenu
        menu={menu([{ kind: "action", label: "Copy", onSelect: vi.fn() }])}
        onClose={vi.fn()}
      />,
    );
    fireEvent.keyDown(document.body, { key: "Escape" });
    window.removeEventListener("keydown", onEscapeBehind);
    expect(onEscapeBehind).not.toHaveBeenCalled();
  });

  // The anchor usually sits in an inner scroller (the tab strip, the file
  // tree), whose scroll event does not bubble.
  it("closes when a scroller under the anchor moves", () => {
    const onClose = vi.fn();
    const { container } = render(
      <div>
        <div data-testid="scroller" />
        <ContextMenu
          menu={menu([{ kind: "action", label: "Open File…", onSelect: vi.fn() }])}
          onClose={onClose}
        />
      </div>,
    );
    fireEvent.scroll(container.querySelector("[data-testid=scroller]") as HTMLElement);
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on an outside mousedown but not on an inside one", () => {
    const onClose = vi.fn();
    render(
      <ContextMenu
        menu={menu([{ kind: "action", label: "Open File…", onSelect: vi.fn() }])}
        onClose={onClose}
      />,
    );

    fireEvent.mouseDown(screen.getByRole("menuitem", { name: "Open File…" }));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalled();
  });

  // The Menu key raises another menu with no mousedown to close this one.
  it("closes on a contextmenu outside but not on one inside", () => {
    const onClose = vi.fn();
    render(
      <ContextMenu
        menu={menu([{ kind: "action", label: "Open File…", onSelect: vi.fn() }])}
        onClose={onClose}
      />,
    );

    fireEvent.contextMenu(screen.getByRole("menuitem", { name: "Open File…" }));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.contextMenu(document.body);
    expect(onClose).toHaveBeenCalled();
  });

  it("stops listening once it is closed", () => {
    const onClose = vi.fn();
    const items: ContextMenuItem[] = [{ kind: "action", label: "Copy", onSelect: vi.fn() }];
    const { rerender } = render(<ContextMenu menu={menu(items)} onClose={onClose} />);
    rerender(<ContextMenu menu={null} onClose={onClose} />);

    fireEvent.mouseDown(document.body);
    fireEvent.contextMenu(document.body);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("is named after what it acts on", () => {
    render(<ContextMenu menu={{ x: 10, y: 20, label: "Setup", items: [] }} onClose={vi.fn()} />);
    expect(screen.getByRole("menu", { name: "Setup" })).toBeInTheDocument();
  });

  // A filter or transform on an ancestor would make it the fixed menu's containing block.
  it("renders outside the component that rendered it", () => {
    const { container } = render(
      <ContextMenu
        menu={menu([{ kind: "action", label: "Copy", onSelect: vi.fn() }])}
        onClose={vi.fn()}
      />,
    );
    expect(container).not.toContainElement(screen.getByRole("menu"));
  });

  // React bubbles the portal's events up the tree that rendered it, drawer included.
  it("keeps its presses from the component that rendered it", () => {
    const onPointerDown = vi.fn();
    render(
      <div onPointerDown={onPointerDown}>
        <ContextMenu
          menu={menu([{ kind: "action", label: "Copy", onSelect: vi.fn() }])}
          onClose={vi.fn()}
        />
      </div>,
    );
    fireEvent.pointerDown(screen.getByRole("menuitem", { name: "Copy" }));
    expect(onPointerDown).not.toHaveBeenCalled();
  });

  it("expands a submenu and runs a nested action", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <ContextMenu
        menu={menu([
          {
            kind: "submenu",
            label: "AI",
            items: [{ kind: "action", label: "Summarize Document", onSelect }],
          },
        ])}
        onClose={onClose}
      />,
    );

    // Submenu collapsed initially.
    expect(screen.queryByRole("menuitem", { name: "Summarize Document" })).toBeNull();

    fireEvent.click(screen.getByRole("menuitem", { name: "AI" }));

    // The nested panel must anchor to its trigger row (absolute), never to the
    // viewport (fixed): `start-full` against the viewport put the whole
    // submenu off-screen, which read as the AI menu doing nothing.
    const panels = screen.getAllByRole("menu");
    const submenuPanel = panels[panels.length - 1];
    expect(submenuPanel.className).toContain("absolute");
    expect(submenuPanel.className).not.toContain("fixed");

    fireEvent.click(screen.getByRole("menuitem", { name: "Summarize Document" }));
    expect(onSelect).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("toggles a submenu closed when its parent is clicked again", () => {
    render(
      <ContextMenu
        menu={menu([
          {
            kind: "submenu",
            label: "AI",
            items: [{ kind: "action", label: "Summarize Document", onSelect: vi.fn() }],
          },
        ])}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("menuitem", { name: "AI" }));
    expect(screen.getByRole("menuitem", { name: "Summarize Document" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: "AI" }));
    expect(screen.queryByRole("menuitem", { name: "Summarize Document" })).toBeNull();
  });

  it("clamps the menu back inside the viewport when it would overflow", () => {
    const big = {
      width: 10000,
      height: 10000,
      top: 0,
      left: 0,
      right: 10000,
      bottom: 10000,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(big);

    render(
      <ContextMenu
        menu={{ x: 99999, y: 99999, items: [{ kind: "action", label: "X", onSelect: vi.fn() }] }}
        onClose={vi.fn()}
      />,
    );

    const surface = screen.getByRole("menu");
    expect(surface.style.left).toBe("4px");
    expect(surface.style.top).toBe("4px");
    vi.restoreAllMocks();
  });

  describe("aligned right", () => {
    const placeAt = (x: number, width: number, alignRight = true) => {
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
        width,
        height: 60,
      } as DOMRect);
      render(
        <ContextMenu
          menu={{
            x,
            y: 20,
            alignRight,
            items: [{ kind: "action", label: "X", onSelect: vi.fn() }],
          }}
          onClose={vi.fn()}
        />,
      );
      return screen.getByRole("menu").style.left;
    };

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("opens to the left of the point, not to its right", () => {
      expect(placeAt(500, 200)).toBe("300px");
    });

    it("opens to the right of the point otherwise", () => {
      expect(placeAt(500, 200, false)).toBe("500px");
    });

    it("stays inside the left edge of the viewport", () => {
      expect(placeAt(150, 200)).toBe("4px");
    });

    it("stays inside the right edge of the viewport", () => {
      expect(placeAt(window.innerWidth + 50, 200)).toBe(`${window.innerWidth - 204}px`);
    });
  });

  describe("keyboard", () => {
    const items: ContextMenuItem[] = ["First", "Second", "Third"].map((label) => ({
      kind: "action",
      label,
      onSelect: vi.fn(),
    }));
    const item = (name: string) => screen.getByRole("menuitem", { name });
    const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });

    it("leaves focus where it was when no trigger is named", () => {
      const { rerender } = render(
        <>
          <button type="button">Row</button>
          <ContextMenu menu={null} onClose={vi.fn()} />
        </>,
      );
      screen.getByRole("button", { name: "Row" }).focus();
      rerender(
        <>
          <button type="button">Row</button>
          <ContextMenu menu={menu(items)} onClose={vi.fn()} />
        </>,
      );
      expect(screen.getByRole("button", { name: "Row" })).toHaveFocus();
    });

    // Without a trigger, Tab is how focus walks the items.
    it("stays open on Tab when no trigger is named", () => {
      const onClose = vi.fn();
      render(<ContextMenu menu={menu(items)} onClose={onClose} />);
      item("First").focus();
      press("Tab");
      expect(onClose).not.toHaveBeenCalled();
    });

    it("moves through the items with the arrow keys, around the ends", () => {
      render(<ContextMenu menu={menu(items)} onClose={vi.fn()} />);
      screen.getByRole("menu").focus();
      press("ArrowDown");
      expect(item("First")).toHaveFocus();
      press("ArrowDown");
      expect(item("Second")).toHaveFocus();
      press("ArrowUp");
      press("ArrowUp");
      expect(item("Third")).toHaveFocus();
      press("ArrowDown");
      expect(item("First")).toHaveFocus();
    });

    it("starts from the last item on ArrowUp", () => {
      render(<ContextMenu menu={menu(items)} onClose={vi.fn()} />);
      screen.getByRole("menu").focus();
      press("ArrowUp");
      expect(item("Third")).toHaveFocus();
    });

    it("leaves other keys to the focused item", () => {
      render(<ContextMenu menu={menu(items)} onClose={vi.fn()} />);
      item("First").focus();
      expect(press("Enter")).toBe(true);
      expect(press("ArrowDown")).toBe(false);
    });
  });

  describe("with a trigger", () => {
    const items: ContextMenuItem[] = [{ kind: "action", label: "Copy", onSelect: vi.fn() }];

    function renderWithTrigger() {
      const ui = (menuModel: ContextMenuModel | null) => (
        <>
          <button type="button">Row</button>
          <button type="button">Elsewhere</button>
          <ContextMenu menu={menuModel} onClose={vi.fn()} />
        </>
      );
      const { rerender } = render(ui(null));
      const trigger = screen.getByRole("button", { name: "Row" });
      const open = () => rerender(ui({ x: 10, y: 20, items, trigger }));
      open();
      return { trigger, rebuild: open, close: () => rerender(ui(null)) };
    }

    it("takes focus on opening and hands it back on closing", () => {
      const { trigger, close } = renderWithTrigger();
      expect(screen.getByRole("menu")).toHaveFocus();
      screen.getByRole("menuitem", { name: "Copy" }).focus();
      close();
      expect(trigger).toHaveFocus();
    });

    it("leaves focus on an item when the open menu is rebuilt", () => {
      const { rebuild } = renderWithTrigger();
      const item = screen.getByRole("menuitem", { name: "Copy" });
      item.focus();
      rebuild();
      expect(item).toHaveFocus();
    });

    it("closes on Tab, which is left to move focus on", () => {
      const onClose = vi.fn();
      const trigger = document.createElement("button");
      render(<ContextMenu menu={{ x: 10, y: 20, items, trigger }} onClose={onClose} />);
      expect(fireEvent.keyDown(screen.getByRole("menu"), { key: "Tab" })).toBe(true);
      expect(onClose).toHaveBeenCalledOnce();
    });

    it("leaves focus the user has moved elsewhere", () => {
      const { trigger, close } = renderWithTrigger();
      const onTriggerFocus = vi.fn();
      trigger.addEventListener("focus", onTriggerFocus);
      const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
      elsewhere.focus();
      close();
      expect(elsewhere).toHaveFocus();
      expect(onTriggerFocus).not.toHaveBeenCalled();
    });
  });

  it("suppresses the native menu on a right-click inside the surface", () => {
    render(
      <ContextMenu
        menu={menu([{ kind: "action", label: "Open File…", onSelect: vi.fn() }])}
        onClose={vi.fn()}
      />,
    );
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    screen.getByRole("menu").dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
