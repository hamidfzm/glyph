import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { contextMenus, showContextMenu } from "@/lib/plugins/contextMenus";
import { PluginContextMenu } from "./PluginContextMenu";

afterEach(() =>
  act(() => {
    for (const menu of contextMenus.list()) menu.close();
  }),
);

function open(label: string) {
  const onSelect = vi.fn();
  act(() => {
    const dispose = showContextMenu({
      x: 5,
      y: 5,
      items: [{ kind: "action", label, onSelect }],
      close: () => dispose(),
    });
  });
  return onSelect;
}

describe("PluginContextMenu", () => {
  it("runs the picked entry and closes", () => {
    render(<PluginContextMenu />);
    const onSelect = open("Paint it");
    fireEvent.click(screen.getByRole("menuitem", { name: "Paint it" }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(contextMenus.list()).toHaveLength(0);
  });

  it("closes on Escape without running anything", () => {
    render(<PluginContextMenu />);
    const onSelect = open("Paint it");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("shows only the newest menu", () => {
    render(<PluginContextMenu />);
    open("First");
    open("Second");
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Second"]);
  });
});
