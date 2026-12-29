import type { Disposer } from "@/lib/plugins/disposer";
import { type CreatableView, registerDocumentView } from "@/lib/plugins/documentViews";
import type { DocumentViewEntry } from "@/lib/plugins/types";

/** A view that edits, creates and reads out .canvas files, as the canvas core plugin's does. */
export function boardView(over: Partial<DocumentViewEntry> = {}): CreatableView {
  return {
    pluginId: "demo",
    id: "board",
    extensions: ["canvas"],
    language: "json",
    title: () => "Board",
    icon: "<svg><rect /></svg>",
    create: { title: () => "New Board", content: "{}" },
    toText: (text) => text,
    editable: true,
    mount: () => {},
    ...over,
  } as CreatableView;
}

export function registerBoardView(over: Partial<DocumentViewEntry> = {}): Disposer {
  return registerDocumentView(boardView(over));
}
