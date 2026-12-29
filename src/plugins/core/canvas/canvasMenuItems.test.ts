import { describe, expect, it, vi } from "vitest";
import type { MenuActionItem, MenuItem } from "@/lib/plugins/types";
import { buildCanvasMenuItems, type CanvasMenuActions } from "./canvasMenuItems";
import { t } from "./testHost";
import type { CanvasNode } from "./types";

const makeActions = (): CanvasMenuActions => ({
  createNode: vi.fn(),
  startEdit: vi.fn(),
  editEdgeLabel: vi.fn(),
  setNodeColor: vi.fn(),
  deleteNode: vi.fn(),
  deleteEdge: vi.fn(),
});

const labels = (items: MenuItem[]) => items.map((i) => (i.kind === "separator" ? "---" : i.label));

const textNode: CanvasNode = { id: "a", type: "text", x: 0, y: 0, width: 10, height: 10, text: "" };

describe("buildCanvasMenuItems", () => {
  it("offers node creation on empty board space", () => {
    const actions = makeActions();
    const items = buildCanvasMenuItems({ kind: "stage" }, actions, t);
    expect(labels(items)).toEqual(["New card", "New group", "New link"]);
    (items[0] as MenuActionItem).onSelect();
    expect(actions.createNode).toHaveBeenCalledWith("text");
    (items[1] as MenuActionItem).onSelect();
    expect(actions.createNode).toHaveBeenCalledWith("group");
    (items[2] as MenuActionItem).onSelect();
    expect(actions.createNode).toHaveBeenCalledWith("link");
  });

  it("offers edit, colour, and delete for a text node", () => {
    const actions = makeActions();
    const items = buildCanvasMenuItems({ kind: "node", node: textNode }, actions, t);
    expect(labels(items)).toEqual(["Edit text", "Color", "---", "Delete"]);
    (items[0] as MenuActionItem).onSelect();
    expect(actions.startEdit).toHaveBeenCalledWith("a");
    (items[3] as MenuActionItem).onSelect();
    expect(actions.deleteNode).toHaveBeenCalledWith("a");
  });

  it("labels the edit entry per node type and omits it for files", () => {
    const actions = makeActions();
    const group: CanvasNode = { id: "g", type: "group", x: 0, y: 0, width: 10, height: 10 };
    const link: CanvasNode = { id: "l", type: "link", x: 0, y: 0, width: 10, height: 10, url: "" };
    const file: CanvasNode = {
      id: "f",
      type: "file",
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      file: "a.md",
    };
    expect(labels(buildCanvasMenuItems({ kind: "node", node: group }, actions, t))[0]).toBe(
      "Edit label",
    );
    expect(labels(buildCanvasMenuItems({ kind: "node", node: link }, actions, t))[0]).toBe(
      "Edit URL",
    );
    expect(labels(buildCanvasMenuItems({ kind: "node", node: file }, actions, t))).toEqual([
      "Color",
      "---",
      "Delete",
    ]);
  });

  it("colour submenu carries the six presets plus clear", () => {
    const actions = makeActions();
    const items = buildCanvasMenuItems({ kind: "node", node: textNode }, actions, t);
    const colour = items.find((i) => i.kind === "submenu");
    expect(colour?.kind).toBe("submenu");
    if (colour?.kind !== "submenu") throw new Error("missing submenu");
    const presets = colour.items as MenuActionItem[];
    expect(presets.map((i) => i.label)).toEqual([
      "Red",
      "Orange",
      "Yellow",
      "Green",
      "Cyan",
      "Purple",
      "Clear color",
    ]);
    presets[2].onSelect();
    expect(actions.setNodeColor).toHaveBeenCalledWith("a", "3");
    presets[6].onSelect();
    expect(actions.setNodeColor).toHaveBeenCalledWith("a", undefined);
  });

  it("offers label editing and delete for an edge", () => {
    const actions = makeActions();
    const items = buildCanvasMenuItems({ kind: "edge", id: "e1" }, actions, t);
    expect(labels(items)).toEqual(["Edit label", "---", "Delete connection"]);
    (items[0] as MenuActionItem).onSelect();
    expect(actions.editEdgeLabel).toHaveBeenCalledWith("e1");
    (items[2] as MenuActionItem).onSelect();
    expect(actions.deleteEdge).toHaveBeenCalledWith("e1");
  });
});
