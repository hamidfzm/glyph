import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextMenuItem } from "@/lib/contextMenuItems";
import { ContextMenu, type ContextMenuModel } from "./ContextMenu";

function menu(items: ContextMenuItem[]) {
  return { x: 10, y: 20, items };
}

function fileMenu(): ContextMenuItem {
  const action = (label: string): ContextMenuItem => ({ kind: "action", label, onSelect: vi.fn() });
  return {
    kind: "submenu",
    label: "File",
    items: [
      action("Open…"),
      { kind: "separator" },
      { kind: "submenu", label: "Export", items: [action("PDF…"), action("HTML…")] },
    ],
  };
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
    expect(screen.getByRole("menu").closest("[data-print-hide=true]")).not.toBeNull();
  });

  // Alt+F4 raises one over an open menu.
  it("leaves a prompt over it its keys", () => {
    const onClose = vi.fn();
    render(
      <>
        <ContextMenu menu={menu([fileMenu()])} onClose={onClose} />
        <div className="prompt-overlay">
          <button type="button">Save</button>
        </div>
      </>,
    );
    const save = screen.getByRole("button", { name: "Save" });
    for (const key of ["Enter", " ", "Escape"]) {
      expect(fireEvent.keyDown(save, { key })).toBe(true);
    }
    expect(onClose).not.toHaveBeenCalled();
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

  it("keeps shortcuts from what is behind it, and lets Alt through to close it", () => {
    const behind = vi.fn();
    document.addEventListener("keydown", behind);
    const { unmount } = render(<ContextMenu menu={menu([fileMenu()])} onClose={vi.fn()} />);

    // Focus can be in the menu or, for the document's own, still behind it.
    for (const target of [screen.getByRole("menu"), document.body]) {
      expect(fireEvent.keyDown(target, { key: "o", ctrlKey: true })).toBe(false);
      expect(behind).not.toHaveBeenCalled();
    }
    fireEvent.keyDown(document.body, { key: "Alt", altKey: true });
    expect(behind).toHaveBeenCalledOnce();

    unmount();
    expect(fireEvent.keyDown(document.body, { key: "o", ctrlKey: true })).toBe(true);
    document.removeEventListener("keydown", behind);
  });

  it("claims every key but those that press a row or move on, so none types behind it", () => {
    render(<ContextMenu menu={menu([fileMenu()])} onClose={vi.fn()} />);
    const panel = screen.getByRole("menu");
    const row = screen.getByRole("menuitem", { name: "File" });
    for (const target of [panel, row, document.body]) {
      for (const key of ["q", "1", "Backspace", "Delete"]) {
        expect(fireEvent.keyDown(target, { key })).toBe(false);
      }
      expect(fireEvent.keyDown(target, { key: "Shift", shiftKey: true })).toBe(true);
    }
    expect(fireEvent.keyDown(panel, { key: "Enter" })).toBe(false);
    expect(fireEvent.keyDown(document.body, { key: "Enter" })).toBe(false);
    expect(fireEvent.keyDown(row, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(row, { key: " " })).toBe(true);
    expect(fireEvent.keyDown(row, { key: "Tab" })).toBe(true);
  });

  it("leaves Alt+F4 to the window, but not Alt+Space, which would press the focused item", () => {
    render(<ContextMenu menu={menu([fileMenu()])} onClose={vi.fn()} />);
    expect(fireEvent.keyDown(document.body, { key: "F4", altKey: true })).toBe(true);
    expect(fireEvent.keyDown(screen.getByRole("menu"), { key: " ", altKey: true })).toBe(false);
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

    fireEvent.click(screen.getByRole("menuitem", { name: "Summarize Document" }));
    expect(onSelect).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("runs nothing for the Enter still held that opened the submenu", () => {
    render(<ContextMenu menu={menu([fileMenu()])} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
    const row = screen.getByRole("menuitem", { name: "Open…" });
    expect(row).toHaveFocus();
    // False when a listener cancels the key, and with it the click.
    expect(fireEvent.keyDown(row, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(row, { key: "Enter" })).toBe(true);
  });

  it("keeps a submenu open when its row is clicked again", () => {
    render(<ContextMenu menu={menu([fileMenu()])} onClose={vi.fn()} />);
    const row = screen.getByRole("menuitem", { name: "File" });
    fireEvent.click(row);
    fireEvent.click(row);
    expect(screen.getByRole("menuitem", { name: "Open…" })).toBeInTheDocument();
  });

  it("opens submenus at any depth, one per panel", () => {
    render(
      <ContextMenu
        menu={menu([fileMenu(), { kind: "submenu", label: "Help", items: [] }])}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Export" }));
    expect(screen.getByRole("menu", { name: "Export" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: "Help" }));
    expect(screen.queryByRole("menu", { name: "File" })).toBeNull();
    expect(screen.queryByRole("menu", { name: "Export" })).toBeNull();
    expect(screen.getByRole("menu", { name: "Help" })).toBeInTheDocument();
  });

  it("leaves a submenu open when the open menu is rebuilt", () => {
    const { rerender } = render(<ContextMenu menu={menu([fileMenu()])} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
    rerender(<ContextMenu menu={menu([fileMenu()])} onClose={vi.fn()} />);
    expect(screen.getByRole("menu", { name: "File" })).toBeInTheDocument();
  });

  // A panel taller than the window scrolls, which is no reason to close it.
  it("stays open while it scrolls itself", () => {
    const onClose = vi.fn();
    render(<ContextMenu menu={menu([fileMenu()])} onClose={onClose} />);
    fireEvent.scroll(screen.getByRole("menu"));
    expect(onClose).not.toHaveBeenCalled();
  });

  describe("item states", () => {
    it("lists a disabled item that does nothing", () => {
      const onSelect = vi.fn();
      const onClose = vi.fn();
      render(
        <ContextMenu
          menu={menu([{ kind: "action", label: "Save", disabled: true, onSelect }])}
          onClose={onClose}
        />,
      );
      const item = screen.getByRole("menuitem", { name: "Save" });
      expect(item).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(item);
      expect(onSelect).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    it.each([true, false])("says whether a check item is on (%s)", (checked) => {
      render(
        <ContextMenu
          menu={menu([{ kind: "action", label: "Auto Save", checked, onSelect: vi.fn() }])}
          onClose={vi.fn()}
        />,
      );
      const item = screen.getByRole("menuitemcheckbox", { name: "Auto Save" });
      expect(item).toHaveAttribute("aria-checked", String(checked));
    });

    it("shows a shortcut beside the name, not in it", () => {
      render(
        <ContextMenu
          menu={menu([
            { kind: "action", label: "Open", shortcut: "Ctrl+Shift+O", onSelect: vi.fn() },
          ])}
          onClose={vi.fn()}
        />,
      );
      const item = screen.getByRole("menuitem", { name: "Open" });
      expect(item).toHaveAttribute("aria-keyshortcuts", "Control+Shift+O");
      expect(screen.getByText("Ctrl+Shift+O")).toBeInTheDocument();
    });
  });

  describe("submenus under the pointer", () => {
    const over = (name: string) =>
      fireEvent.pointerOver(screen.getByRole("menuitem", { name }), { pointerType: "mouse" });

    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    function open() {
      render(
        <ContextMenu
          menu={menu([
            fileMenu(),
            { kind: "separator" },
            { kind: "action", label: "Copy", onSelect: vi.fn() },
          ])}
          onClose={vi.fn()}
        />,
      );
    }
    const wait = () => act(() => vi.advanceTimersByTime(200));

    it("opens after a pause and closes over another row", () => {
      open();
      over("File");
      expect(screen.queryByRole("menu", { name: "File" })).toBeNull();
      wait();
      expect(screen.getByRole("menu", { name: "File" })).toBeInTheDocument();
      over("Copy");
      wait();
      expect(screen.queryByRole("menu", { name: "File" })).toBeNull();
    });

    it("stays open when the pointer crosses another row to reach it", () => {
      open();
      over("File");
      wait();
      over("Copy");
      fireEvent.pointerEnter(screen.getByRole("menu", { name: "File" }));
      wait();
      expect(screen.getByRole("menu", { name: "File" })).toBeInTheDocument();
    });

    it("stays open when the pointer comes back over its row, or rests on a separator", () => {
      open();
      over("File");
      wait();
      const submenu = screen.getByRole("menu", { name: "File" });
      over("File");
      wait();
      const root = screen.getAllByRole("menu")[0] as HTMLElement;
      fireEvent.pointerOver(within(root).getByRole("separator"), { pointerType: "mouse" });
      wait();
      expect(screen.getByRole("menu", { name: "File" })).toBe(submenu);
    });

    it("does not take focus from outside the menu", () => {
      open();
      over("Copy");
      expect(document.body).toHaveFocus();
    });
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

  describe("submenus from the keyboard", () => {
    const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });
    const item = (name: string) => screen.getByRole("menuitem", { name });

    function open() {
      const onClose = vi.fn();
      render(<ContextMenu menu={menu([fileMenu()])} onClose={onClose} />);
      item("File").focus();
      return onClose;
    }

    afterEach(() => {
      document.documentElement.dir = "";
    });

    it.each([
      ["ltr", "ArrowRight", "ArrowLeft"],
      ["rtl", "ArrowLeft", "ArrowRight"],
    ])("in %s opens with %s and goes back with %s", (dir, inward, outward) => {
      document.documentElement.dir = dir;
      open();
      press(outward);
      expect(screen.queryByRole("menu", { name: "File" })).toBeNull();
      press(inward);
      expect(item("Open…")).toHaveFocus();
      press("ArrowDown");
      press(inward);
      expect(item("PDF…")).toHaveFocus();
      press(outward);
      expect(item("Export")).toHaveFocus();
      expect(screen.queryByRole("menu", { name: "Export" })).toBeNull();
    });

    it("moves back into a submenu the pointer left open", () => {
      open();
      press("ArrowRight");
      expect(item("Open…")).toHaveFocus();
      item("File").focus();
      press("ArrowRight");
      expect(item("Open…")).toHaveFocus();
    });

    it("leaves the focus on the row when a click opens its submenu", () => {
      open();
      item("File").focus();
      fireEvent.click(item("File"), { detail: 1 });
      expect(item("Open…")).toBeInTheDocument();
      expect(item("File")).toHaveFocus();
    });

    it("goes back one level on Escape, and closes from the first", () => {
      const onClose = open();
      press("ArrowRight");
      press("Escape");
      expect(item("File")).toHaveFocus();
      expect(onClose).not.toHaveBeenCalled();
      press("Escape");
      expect(onClose).toHaveBeenCalledOnce();
    });

    it("jumps to the row starting with a letter", () => {
      open();
      press("ArrowRight");
      press("e");
      expect(item("Export")).toHaveFocus();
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
