// Builds the items for the Outline's right-click menu. Pure like
// `contextMenuItems`: no React, so the items are unit testable on their own.

import type { TFunction } from "i18next";
import type { TocEntry } from "@/hooks/useTableOfContents";
import { type ContextMenuItem, copySelection } from "./contextMenuItems";

export function buildOutlineMenuItems(entry: TocEntry, t: TFunction<"common">): ContextMenuItem[] {
  return [
    {
      kind: "action",
      label: t("headingAnchor.label"),
      onSelect: () => copySelection(`#${entry.id}`),
    },
    {
      kind: "action",
      label: t("outlineMenu.copyHeadingText"),
      onSelect: () => copySelection(entry.text),
    },
  ];
}
