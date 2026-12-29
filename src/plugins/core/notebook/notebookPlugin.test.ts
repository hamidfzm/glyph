import { act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  DocumentViewContribution,
  GlyphPluginContext,
  ViewedDocument,
} from "@/lib/plugins/types";
import plugin from "./notebookPlugin";

const EMPTY: ViewedDocument = {
  path: "/p/a.ipynb",
  getText: () => '{"nbformat": 4, "nbformat_minor": 5, "cells": []}',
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
    markdown: { mount: vi.fn() },
    documents: { registerDocumentView: (view: DocumentViewContribution) => views.push(view) },
  } as unknown as GlyphPluginContext);
  return { view: views[0], registerTranslations, addStyles };
}

describe("notebook plugin", () => {
  it("claims .ipynb as JSON, titled in the app's language", () => {
    const { view, registerTranslations, addStyles } = activate();
    expect(view).toMatchObject({ extensions: ["ipynb"], language: "json" });
    expect(view.title()).toBe("<glyph.core.notebook:title>");
    expect(registerTranslations.mock.calls.map(([locale]) => locale).sort()).toEqual([
      "de",
      "en",
      "es",
      "fa",
      "zh",
    ]);
    expect(addStyles).toHaveBeenCalledOnce();
  });

  it("holds exports back until its cells are drawn", async () => {
    const el = document.createElement("div");
    const cleanups: (() => void)[] = [];
    await act(async () => {
      activate().view.mount(el, EMPTY, (cleanup) => cleanups.push(cleanup));
      expect(el).toHaveAttribute("aria-busy", "true");
    });
    expect(el).not.toHaveAttribute("aria-busy");
    expect(el.textContent).toBe("<glyph.core.notebook:empty>");
    act(() => {
      for (const cleanup of cleanups) cleanup();
    });
  });

  it("leaves no busy mark when it goes before it was drawn", () => {
    const el = document.createElement("div");
    act(() => activate().view.mount(el, EMPTY, (cleanup) => cleanup()));
    expect(el).not.toHaveAttribute("aria-busy");
    expect(el.textContent).toBe("");
  });
});
