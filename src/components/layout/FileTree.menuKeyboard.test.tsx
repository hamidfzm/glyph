import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderFileTree } from "@/test/renderFileTree";

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.dir = "";
});

const row = (name: string) => screen.getByRole("button", { name });

// The Menu key raises contextmenu with no pointer position: 0,0 in WebKit.
function openFromKeyboard(name: string) {
  row(name).focus();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.getAttribute("role") === "menu") return { width: 200, height: 60 } as DOMRect;
    return { left: 8, right: 248, bottom: 34 } as DOMRect;
  });
  fireEvent.contextMenu(row(name), { clientX: 0, clientY: 0 });
}

// Where focus is once the action goes async, which is when its dialog opens. A
// native dialog keeps that element focused, and a prompt hands focus back to it.
function focusAtDialog() {
  const seen: { element: Element | null } = { element: null };
  const action = vi.fn(async () => {
    await Promise.resolve();
    seen.element = document.activeElement;
    return true;
  });
  return { seen, action };
}

describe("FileTree context menu placement", () => {
  it("opens at the pointer", () => {
    renderFileTree();
    fireEvent.contextMenu(row("post.md"), { clientX: 120, clientY: 30 });
    expect(screen.getByRole("menu")).toHaveStyle({ left: "120px", top: "30px" });
  });

  it("opens under the focused row from the keyboard", () => {
    renderFileTree();
    openFromKeyboard("post.md");
    expect(screen.getByRole("menu")).toHaveStyle({ left: "8px", top: "34px" });
  });

  it("opens against the row's end edge in a right-to-left locale", () => {
    document.documentElement.dir = "rtl";
    renderFileTree();
    openFromKeyboard("subdir");
    expect(screen.getByRole("menu")).toHaveStyle({ left: "48px", top: "34px" });
  });
});

describe("FileTree context menu focus", () => {
  it("takes focus and returns it to the row on Escape", () => {
    renderFileTree();
    openFromKeyboard("post.md");
    expect(screen.getByRole("menu", { name: "post.md" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(row("post.md")).toHaveFocus();
  });

  it("closes on Tab, with focus back on the row to move on from", () => {
    renderFileTree();
    openFromKeyboard("subdir");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Tab" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(row("subdir")).toHaveFocus();
  });

  it("is named after the workspace folder in the empty area", () => {
    const { container } = renderFileTree();
    fireEvent.contextMenu(container.querySelector("[data-filetree-root]") as Element);
    expect(screen.getByRole("menu", { name: "root" })).toHaveFocus();
  });

  it("has focus back on the row by the time Delete's dialog opens", async () => {
    const { seen, action } = focusAtDialog();
    renderFileTree({ onDelete: action });
    openFromKeyboard("post.md");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowUp" });
    const item = screen.getByRole("menuitem", { name: "Delete" });
    expect(item).toHaveFocus();
    fireEvent.click(item);
    await waitFor(() => expect(seen.element).toBe(row("post.md")));
  });

  it("has focus back on the row by the time Move's folder picker opens", async () => {
    const { seen, action } = focusAtDialog();
    renderFileTree({ onMove: action });
    openFromKeyboard("post.md");
    const item = screen.getByRole("menuitem", { name: "Move to…" });
    item.focus();
    fireEvent.click(item);
    await waitFor(() => expect(seen.element).toBe(row("post.md")));
  });

  it("leaves focus in Rename's field once the menu closes", async () => {
    renderFileTree();
    openFromKeyboard("post.md");
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    expect(await screen.findByRole("textbox")).toHaveFocus();
  });

  it("leaves a right-click in Rename's field to the field's own menu", async () => {
    const onRename = vi.fn(async () => null);
    renderFileTree({ onRename });
    openFromKeyboard("post.md");
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const field = await screen.findByRole("textbox");
    expect(fireEvent.contextMenu(field)).toBe(true);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(onRename).not.toHaveBeenCalled();
  });
});
