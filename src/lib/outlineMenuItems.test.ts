import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextMenuActionItem } from "./contextMenuItems";
import { buildOutlineMenuItems } from "./outlineMenuItems";

const writeText = vi.fn();
Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

const entry = { id: "setup-1", text: "Setup & teardown", level: 2 };

// The builder just labels items, so echoing the key keeps the assertions readable.
const t = ((key: string) => key) as unknown as Parameters<typeof buildOutlineMenuItems>[1];

function select(label: string): void {
  const item = buildOutlineMenuItems(entry, t).find(
    (i) => i.kind === "action" && i.label === label,
  ) as ContextMenuActionItem;
  item.onSelect();
}

describe("buildOutlineMenuItems", () => {
  beforeEach(() => {
    writeText.mockReset();
    writeText.mockResolvedValue(undefined);
  });

  it("offers the link and the text of the heading", () => {
    expect(buildOutlineMenuItems(entry, t)).toEqual([
      expect.objectContaining({ kind: "action", label: "headingAnchor.label" }),
      expect.objectContaining({ kind: "action", label: "outlineMenu.copyHeadingText" }),
    ]);
  });

  it("copies the heading's anchor as the link", () => {
    select("headingAnchor.label");
    expect(writeText).toHaveBeenCalledExactlyOnceWith("#setup-1");
  });

  it("copies the heading's text", () => {
    select("outlineMenu.copyHeadingText");
    expect(writeText).toHaveBeenCalledExactlyOnceWith("Setup & teardown");
  });
});
