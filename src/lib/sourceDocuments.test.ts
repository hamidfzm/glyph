import { afterEach, describe, expect, it } from "vitest";
import type { Disposer } from "@/lib/plugins/disposer";
import { registerDocumentView } from "@/lib/plugins/documentViews";
import { registerFileType } from "@/lib/plugins/fileTypes";
import { fenceSource, isFencedDocument, isSourceDocument, sourceLanguage } from "./sourceDocuments";

let dispose: Disposer | undefined;
const disposers: Disposer[] = [];
afterEach(() => {
  dispose?.();
  dispose = undefined;
  for (const remove of disposers.splice(0)) remove();
});

describe("isSourceDocument", () => {
  it("counts .d2 even while no plugin claims it", () => {
    expect(isSourceDocument("/p/arch.d2")).toBe(true);
  });

  it("counts a plugin file type only while it is registered", () => {
    expect(isSourceDocument("/p/seq.puml")).toBe(false);
    dispose = registerFileType({ extensions: ["puml"], language: "plantuml" });
    expect(isSourceDocument("/p/seq.puml")).toBe(true);
  });

  it("leaves markdown alone", () => {
    expect(isSourceDocument("/p/notes.md")).toBe(false);
  });
});

describe("isFencedDocument", () => {
  it.each([
    ["an untitled document", "Untitled-1", false],
    ["an Android content id", "content://com.android.providers.downloads/document/msf%3A12", false],
    ["a markdown note", "/p/notes.md", false],
    ["a notebook, whatever plugin is on", "/p/analysis.ipynb", true],
    ["a canvas, whatever plugin is on", "/p/board.canvas", true],
    ["a .d2 diagram", "/p/arch.d2", true],
    ["a file whose plugin is off", "/p/seq.puml", true],
  ])("%s: %s", (_, path, fenced) => {
    expect(isFencedDocument(path)).toBe(fenced);
  });
});

describe("sourceLanguage", () => {
  const view = (language: string, extensions: string[]) => ({
    pluginId: "p",
    id: `v-${language}`,
    extensions,
    language,
    title: () => "View",
    mount: () => {},
  });

  it("is JSON for a notebook, whatever plugin claimed .ipynb", () => {
    expect(sourceLanguage("/p/a.ipynb")).toBe("json");
    disposers.push(registerFileType({ extensions: ["ipynb"], language: "mermaid" }));
    expect(sourceLanguage("/p/a.ipynb")).toBe("json");
  });

  it("takes a document view's language over another plugin's file type", () => {
    disposers.push(registerFileType({ extensions: ["recipe"], language: "mermaid" }));
    disposers.push(registerDocumentView(view("yaml", ["recipe", "dish"])));
    expect(sourceLanguage("/p/a.recipe")).toBe("yaml");
    expect(sourceLanguage("/p/a.dish")).toBe("yaml");
  });

  it("takes a file type's language, or none for a file no plugin claims", () => {
    disposers.push(registerFileType({ extensions: ["puml"], language: "plantuml" }));
    expect(sourceLanguage("/p/a.puml")).toBe("plantuml");
    expect(sourceLanguage("/p/a.d2")).toBe("");
  });
});

describe("fenceSource", () => {
  it("fences the body with the language, trimming trailing space", () => {
    expect(fenceSource("x -> y\n\n  ", "d2")).toBe("```d2\nx -> y\n```\n");
  });

  it("shows plain source in an untagged fence", () => {
    expect(fenceSource("x -> y", "")).toBe("```\nx -> y\n```\n");
  });

  it("outruns any backtick run in the body so it cannot close the fence", () => {
    const body = "label: ````code````";
    expect(fenceSource(body, "d2")).toBe(`\`\`\`\`\`d2\n${body}\n\`\`\`\`\`\n`);
  });

  it("handles huge bodies of backtick runs and whitespace without blowing the stack", () => {
    // One argument per run used to go through Math.max, which overflows the
    // call stack past ~65k runs; a long trailing whitespace run was quadratic.
    const runs = "` ".repeat(200_000);
    const spaces = " ".repeat(200_000);
    const started = performance.now();
    expect(fenceSource(runs, "d2").startsWith("```d2\n")).toBe(true);
    expect(fenceSource(`a${spaces}b${spaces}`, "d2")).toContain("a");
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
