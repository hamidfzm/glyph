import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  Direction,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

// The editor's margin: how wide the line-number gutter is, so the stylesheet
// can centre the text on the pane as Read does (editorTheme.ts), and the `#`
// marks that open a heading, which hang in the margin where it has room
// (editor.css), so a heading's text starts on the body's edge.

const headingMark = Decoration.mark({ class: "cm-heading-mark" });

/** Room the longest mark, `###### `, needs between the gutter and the text, in px. */
export const HANGING_MARK_ROOM = 56;

/** Each opening run of `#` in view, with the blank that follows it. */
function headingMarks(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const { doc } = view.state;
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter(node) {
        if (node.name !== "HeaderMark") return;
        // A setext underline stays in the line.
        if (!node.node.parent?.name.startsWith("ATXHeading")) return;
        // So does a closing run, and a heading set in from the line's start (in
        // a quote or a list item), where a hung mark would cover what precedes it.
        const line = doc.lineAt(node.from);
        if (node.from !== line.from) return;
        const blank = /^[ \t]+/.exec(doc.sliceString(node.to, line.to));
        if (blank) builder.add(node.from, node.to + blank[0].length, headingMark);
      },
    });
  }
  return builder.finish();
}

interface Margin {
  gutter: number;
  /** Between the gutter and the first letter of a line. */
  room: number;
}

export const editorMargin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    gutter = -1;
    // One request object, so the measures a scroll queues collapse into one.
    readonly request = {
      key: this,
      read: () => this.measure(),
      write: (margin: Margin) => this.apply(margin),
    };

    constructor(readonly view: EditorView) {
      this.decorations = headingMarks(view);
      view.requestMeasure(this.request);
    }

    update(update: ViewUpdate) {
      // An edit changes the tree too, so the tree and the viewport cover every case.
      const reparsed = syntaxTree(update.startState) !== syntaxTree(update.state);
      if (update.viewportChanged || reparsed) {
        this.decorations = headingMarks(update.view);
      }
      // Layout may not be read during an update. A changed document counts as changed geometry.
      if (update.geometryChanged) this.view.requestMeasure(this.request);
    }

    measure(): Margin {
      const { contentDOM, dom } = this.view;
      const gutters = dom.querySelector<HTMLElement>(".cm-gutters");
      const content = contentDOM.getBoundingClientRect();
      const padding = Number.parseFloat(getComputedStyle(contentDOM).paddingInlineStart) || 0;
      if (!gutters) return { gutter: 0, room: padding };
      const gutter = gutters.getBoundingClientRect();
      const ltr = this.view.textDirection === Direction.LTR;
      const gap = ltr ? content.left - gutter.right : gutter.left - content.right;
      return { gutter: gutter.width, room: gap + padding };
    }

    apply({ gutter, room }: Margin) {
      // On the scroller: CodeMirror rewrites the editor element's own class list.
      // Written only on a change: the property moves the text, which measures again.
      if (gutter !== this.gutter) {
        this.gutter = gutter;
        this.view.scrollDOM.style.setProperty("--glyph-gutter-width", `${gutter}px`);
      }
      this.view.scrollDOM.classList.toggle("cm-hanging-marks", room >= HANGING_MARK_ROOM);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
