import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pickSave } from "@/lib/pickers";
import { mountDocumentBody } from "@/test/mountDocumentBody";
import { runExporter } from "./runExporter";

vi.mock("@/lib/pickers", () => ({
  pickSave: vi.fn(),
}));

import type { ExporterContribution } from "./types";

function exporter(over: Partial<ExporterContribution> = {}): ExporterContribution {
  return {
    id: "x.slides",
    label: "Slides",
    extension: "html",
    build: async (html) => `<deck>${html}</deck>`,
    ...over,
  };
}

function setBody() {
  mountDocumentBody("<h1>Doc</h1>");
}

describe("runExporter", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockResolvedValue(undefined);
    vi.mocked(pickSave).mockReset();
  });

  it("does nothing when no document is rendered", async () => {
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    await runExporter({ exporter: exporter(), content: null });
    expect(pickSave).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("does nothing when the save dialog is cancelled", async () => {
    setBody();
    vi.mocked(pickSave).mockResolvedValue(null);
    const onDestinationPicked = vi.fn();
    await runExporter({ exporter: exporter(), content: null, onDestinationPicked });
    expect(invoke).not.toHaveBeenCalled();
    expect(onDestinationPicked).not.toHaveBeenCalled();
  });

  it("says a destination was picked before the plugin builds", async () => {
    setBody();
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const onDestinationPicked = vi.fn();
    const build = vi.fn(async () => {
      expect(onDestinationPicked).toHaveBeenCalledOnce();
      return "deck";
    });
    await runExporter({ exporter: exporter({ build }), content: null, onDestinationPicked });
    expect(build).toHaveBeenCalledOnce();
  });

  it("hands the plugin no local path of an image it could not inline", async () => {
    mountDocumentBody('<img src="asset://localhost/%2Fhome%2Fme%2Fpic.png" alt="pic">');
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Load failed")));
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const build = vi.fn(async (html: string) => html);

    await runExporter({ exporter: exporter({ build }), content: null });
    vi.unstubAllGlobals();

    expect(build.mock.calls[0][0]).toBe('<img alt="pic">');
  });

  it("writes string output via write_file with the derived filename", async () => {
    setBody();
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    await runExporter({
      exporter: exporter(),
      filePath: "/ws/note.md",
      content: "# Doc",
    });

    expect(pickSave).toHaveBeenCalledWith(expect.stringMatching(/note\.html$/), "Slides", ["html"]);
    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "write_file");
    expect(call?.[1]).toMatchObject({ path: "/out.html" });
    expect((call![1] as { content: string }).content).toContain("<deck>");
  });

  it("hands the exporter the document title, app styles, and theme", async () => {
    setBody();
    document.documentElement.classList.add("dark");
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const build = vi.fn(async () => "deck");
    await runExporter({ exporter: exporter({ build }), content: "# Talk" });
    document.documentElement.classList.remove("dark");

    expect(build).toHaveBeenCalledWith(expect.stringContaining("<h1>Doc</h1>"), {
      title: "Talk",
      css: expect.any(String),
      dark: true,
    });
  });

  it("hands the exporter styles it can inline in a <style> element", async () => {
    setBody();
    const style = document.createElement("style");
    style.textContent = '.x::after{content:"</style><script>alert(1)</script>"}';
    document.head.append(style);
    vi.mocked(pickSave).mockResolvedValue("/out.html");
    const build = vi.fn<ExporterContribution["build"]>(async () => "deck");
    try {
      await runExporter({ exporter: exporter({ build }), content: null });
    } finally {
      style.remove();
    }

    const { css } = build.mock.calls[0][1];
    expect(css).toContain(String.raw`<\/style><script>alert(1)<\/script>`);
    expect(css).not.toContain("</");
  });

  it("writes binary output via write_binary_file", async () => {
    setBody();
    vi.mocked(pickSave).mockResolvedValue("/out.bin");
    await runExporter({
      exporter: exporter({ extension: "bin", build: async () => new Uint8Array([1, 2, 3]) }),
      content: null,
    });

    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "write_binary_file");
    expect(call?.[1]).toMatchObject({ path: "/out.bin", contents: [1, 2, 3] });
  });
});
