import { act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  DocumentViewContribution,
  GlyphPluginContext,
  ViewedDocument,
} from "@/lib/plugins/types";
import plugin from "./canvasPlugin";

const EMPTY: ViewedDocument = {
  path: "/p/a.canvas",
  getText: () => '{"nodes": [], "edges": []}',
  onChange: () => () => {},
  getMode: () => "view",
  onModeChange: () => () => {},
  commit: () => false,
};

function activate() {
  const views: DocumentViewContribution[] = [];
  const registerTranslations = vi.fn();
  const addStyles = vi.fn();
  plugin.activate({
    registerTranslations,
    i18n: { t: (key: string) => `<${key}>`, onLanguageChange: () => () => {} },
    ui: { addStyles },
    markdown: {},
    navigation: {},
    workspace: { getRoot: () => null, onChange: () => () => {} },
    documents: { registerDocumentView: (view: DocumentViewContribution) => views.push(view) },
  } as unknown as GlyphPluginContext);
  return { view: views[0], registerTranslations, addStyles };
}

describe("canvas plugin", () => {
  it("claims .canvas as editable JSON, titled in the app's language", () => {
    const { view, registerTranslations, addStyles } = activate();
    expect(view).toMatchObject({ extensions: ["canvas"], language: "json", editable: true });
    expect(view.title()).toBe("<glyph.core.canvas:title>");
    expect(registerTranslations.mock.calls.map(([locale]) => locale).sort()).toEqual([
      "de",
      "en",
      "es",
      "fa",
      "zh",
    ]);
    expect(addStyles).toHaveBeenCalledOnce();
  });

  it("starts a new canvas as an empty board", () => {
    const { create } = activate().view;
    expect(create?.title()).toBe("<glyph.core.canvas:newCanvas>");
    expect(JSON.parse(create?.content ?? "")).toEqual({ nodes: [], edges: [] });
  });

  it("holds exports back until the board is drawn", async () => {
    const el = document.createElement("div");
    const cleanups: (() => void)[] = [];
    await act(async () => {
      activate().view.mount(el, EMPTY, (cleanup) => cleanups.push(cleanup));
      expect(el).toHaveAttribute("aria-busy", "true");
    });
    expect(el).not.toHaveAttribute("aria-busy");
    expect(el.querySelector(".glyph-canvas")).not.toBeNull();
    act(() => {
      for (const cleanup of cleanups) cleanup();
    });
    expect(el.textContent).toBe("");
  });
});
