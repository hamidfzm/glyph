import { markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { Direction, EditorView, lineNumbers } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { editorMargin, HANGING_MARK_ROOM } from "./editorMargin";

let cleanup = () => {};
afterEach(() => cleanup());

function mount(doc: string, { gutter = true } = {}) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const extensions = [markdown(), editorMargin, ...(gutter ? [lineNumbers()] : [])];
  const view = new EditorView({ state: EditorState.create({ doc, extensions }), parent });
  cleanup = () => {
    view.destroy();
    parent.remove();
  };
  const plugin = view.plugin(editorMargin);
  if (!plugin) throw new Error("the margin plugin did not load");
  return { view, plugin };
}

const marks = (view: EditorView) =>
  [...view.contentDOM.querySelectorAll(".cm-heading-mark")].map((mark) => mark.textContent);

const rect = (left: number, right: number) => ({ left, right, width: right - left }) as DOMRect;

/** happy-dom has no layout, so the geometry the plugin reads is stubbed: a 30px gutter, 32px of padding. */
function layout(view: EditorView, gutter: DOMRect, content: DOMRect) {
  const gutters = view.dom.querySelector<HTMLElement>(".cm-gutters");
  if (gutters) gutters.getBoundingClientRect = () => gutter;
  view.contentDOM.getBoundingClientRect = () => content;
  view.contentDOM.style.paddingInlineStart = "32px";
}

describe("heading marks", () => {
  it("marks each opening run of # together with the space after it", () => {
    const { view } = mount("# One\n\ntext\n\n### Three\n");
    expect(marks(view)).toEqual(["# ", "### "]);
  });

  it("leaves a setext underline, a closing run and a tag in the line", () => {
    const { view } = mount("Title\n=====\n\n## Two ##\n\n#tag\n");
    expect(marks(view)).toEqual(["## "]);
  });

  // Each ends in a blank or sits after other text, so only its own guard keeps it out.
  it.each([
    ["a setext underline with a blank after it", "Title\n=== \n"],
    ["a closing run with a blank after it", "Two ## \n"],
    ["a heading set in from the line's start", "  # Indented\n"],
    ["a heading in a quote", "> # Quoted\n"],
    ["a heading in a list item", "- # Item\n"],
    ["a run with nothing after it", "#\n"],
  ])("leaves %s in the line", (_name, doc) => {
    const { view } = mount(doc);
    expect(marks(view)).toEqual([]);
  });

  it("takes a tab, or every space, after the run into the mark", () => {
    const { view } = mount("#\tTab\n\n##  Two\n");
    expect(marks(view)).toEqual(["#\t", "##  "]);
  });

  // Same length, so the viewport stays put and only the new parse reports the change.
  it("marks a line turned into a heading in place", () => {
    const { view } = mount("x Title\n");
    view.dispatch({ changes: { from: 0, to: 1, insert: "#" } });
    expect(marks(view)).toEqual(["# "]);
  });

  it("marks a heading typed after the editor opened", () => {
    const { view } = mount("text\n");
    view.dispatch({ changes: { from: 0, insert: "## New\n\n" } });
    expect(marks(view)).toEqual(["## "]);
  });
});

describe("editor margin", () => {
  it("hangs the marks where the pane leaves room between the gutter and the text", () => {
    const { view, plugin } = mount("# One\n");
    layout(view, rect(0, 30), rect(130, 930));
    expect(plugin.measure()).toEqual({ gutter: 30, room: 132 });
    plugin.apply(plugin.measure());
    expect(view.scrollDOM.style.getPropertyValue("--glyph-gutter-width")).toBe("30px");
    expect(view.scrollDOM.classList.contains("cm-hanging-marks")).toBe(true);
  });

  it("keeps the marks in the line once the text sits against the gutter", () => {
    const { view, plugin } = mount("# One\n");
    layout(view, rect(0, 30), rect(130, 930));
    plugin.apply(plugin.measure());
    layout(view, rect(0, 30), rect(30, 830));
    plugin.apply(plugin.measure());
    expect(view.scrollDOM.classList.contains("cm-hanging-marks")).toBe(false);
  });

  it("hangs the marks at exactly the room the longest one needs", () => {
    const { view, plugin } = mount("# One\n");
    plugin.apply({ gutter: 30, room: HANGING_MARK_ROOM });
    expect(view.scrollDOM.classList.contains("cm-hanging-marks")).toBe(true);
    plugin.apply({ gutter: 30, room: HANGING_MARK_ROOM - 1 });
    expect(view.scrollDOM.classList.contains("cm-hanging-marks")).toBe(false);
  });

  it("measures from the gutter's other side where the editor runs right to left", () => {
    const { view, plugin } = mount("# One\n");
    Object.defineProperty(view, "textDirection", { value: Direction.RTL });
    layout(view, rect(970, 1000), rect(70, 870));
    expect(plugin.measure()).toEqual({ gutter: 30, room: 132 });
  });

  it("reports no gutter, and the padding as the room, for an editor without line numbers", () => {
    const { view, plugin } = mount("# One\n", { gutter: false });
    layout(view, rect(0, 0), rect(100, 900));
    expect(plugin.measure()).toEqual({ gutter: 0, room: 32 });
  });

  const measured = async () => {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await new Promise((resolve) => setTimeout(resolve, 20));
  };

  // CodeMirror rewrites the editor element's class list on focus, so neither lives there.
  it("writes the gutter's width on the scroller once the editor is laid out", async () => {
    const { view } = mount("# One\n");
    await measured();
    expect(view.scrollDOM.style.getPropertyValue("--glyph-gutter-width")).toBe("0px");
    expect(view.dom.style.getPropertyValue("--glyph-gutter-width")).toBe("");
  });

  it("measures again after the document changes, which can widen the gutter", async () => {
    const { view } = mount("# One\n");
    await measured();
    layout(view, rect(0, 30), rect(130, 930));
    view.dispatch({ changes: { from: 0, insert: "text\n" } });
    await measured();
    expect(view.scrollDOM.style.getPropertyValue("--glyph-gutter-width")).toBe("30px");
    expect(view.scrollDOM.classList.contains("cm-hanging-marks")).toBe(true);
  });
});
