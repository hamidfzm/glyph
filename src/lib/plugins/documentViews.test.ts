import { afterEach, describe, expect, it, vi } from "vitest";
import type { Disposer } from "./disposer";
import {
  blurEditableView,
  creatableViews,
  documentViewFor,
  documentViews,
  newDocumentTitle,
  registerDocumentView,
} from "./documentViews";
import { fileTypeFor, fileTypes } from "./fileTypes";
import type { DocumentViewEntry } from "./types";

const disposers: Disposer[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

function register(overrides: Partial<DocumentViewEntry> = {}) {
  const dispose = registerDocumentView({
    pluginId: "demo",
    id: "board",
    extensions: [".Board"],
    language: "json",
    title: () => "Board",
    mount: vi.fn(),
    ...overrides,
  });
  disposers.push(dispose);
  return dispose;
}

describe("registerDocumentView", () => {
  it("claims the files of its extension, which then open and show as source too", () => {
    register();
    expect(documentViewFor("/ws/Plan.BOARD")?.id).toBe("board");
    expect(documentViewFor("/ws/plan.md")).toBeUndefined();
    expect(fileTypeFor("/ws/plan.board")?.language).toBe("json");
  });

  it("takes the view and its file type away together", () => {
    const dispose = register();
    dispose();
    expect(documentViews.list()).toEqual([]);
    expect(fileTypes.list()).toEqual([]);
  });

  it("keeps the earliest view for a shared extension until it goes", () => {
    const dispose = register({ id: "first" });
    register({ id: "second" });
    expect(documentViewFor("a.board")?.id).toBe("first");
    dispose();
    expect(documentViewFor("a.board")?.id).toBe("second");
  });

  it.each([
    ["no id", { id: undefined }],
    ["a title that is not a function", { title: "Board" }],
    ["no mount", { mount: undefined }],
    ["no extensions", { extensions: [] }],
    ["exports without a board", { editable: true, exports: { page: vi.fn() } }],
    ["exports without a page", { editable: true, exports: { board: vi.fn() } }],
    ["exports of a view that is not editable", { exports: { page: vi.fn(), board: vi.fn() } }],
    ["a language that could break out of its fence", { language: "x\n```" }],
    ["a markdown extension", { extensions: ["md"] }],
    ["an icon that is not text", { icon: {} }],
    ["a toText that is not a function", { toText: "text" }],
    ["a create without a title", { create: { content: "" } }],
    ["a create without content", { create: { title: (): string => "New" } }],
    [
      "a create with an icon that is not text",
      { create: { title: (): string => "", content: "", icon: 1 } },
    ],
    ["an image extension beside its own", { extensions: ["board", "png"] }],
  ])("refuses %s, adding nothing", (_, bad) => {
    expect(() => register(bad as unknown as Partial<DocumentViewEntry>)).toThrow();
    expect(documentViews.list()).toEqual([]);
    expect(fileTypes.list()).toEqual([]);
  });
});

describe("creatableViews", () => {
  it("lists the views that offer a new document, titled in the language of the moment", () => {
    register();
    register({ id: "maker", create: { title: () => "New Board", content: "{}" } });
    const views = creatableViews(documentViews.list());
    expect(views.map(({ id }) => id)).toEqual(["maker"]);
    expect(newDocumentTitle(views[0])).toBe("New Board");
  });
});

describe("blurEditableView", () => {
  it("leaves a focused drawing alone, which holds no typing", () => {
    document.body.innerHTML = '<div data-editable-view><svg tabindex="0"></svg></div>';
    const drawing = document.querySelector("svg") as SVGSVGElement;
    drawing.focus();
    expect(document.activeElement).toBe(drawing);
    expect(blurEditableView()).toBeNull();
    expect(document.activeElement).toBe(drawing);
    document.body.innerHTML = "";
  });
});
