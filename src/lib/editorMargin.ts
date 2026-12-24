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

/** Each opening run of `#` in view, with the space that follows it. */
export function headingMarks(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const { doc } = view.state;
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter(node) {
        if (node.name !== "HeaderMark") return;
        // A setext underline and a closing run of marks stay in the line.
        if (!node.node.parent?.name.startsWith("ATXHeading")) return;
        const line = doc.lineAt(node.from);
        if (node.from !== line.from || doc.sliceString(node.to, node.to + 1) !== " ") return;
        builder.add(node.from, node.to + 1, headingMark);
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

    constructor(readonly view: EditorView) {
      this.decorations = headingMarks(view);
      this.schedule();
    }

    update(update: ViewUpdate) {
      const reparsed = syntaxTree(update.startState) !== syntaxTree(update.state);
      if (update.docChanged || update.viewportChanged || reparsed) {
        this.decorations = headingMarks(update.view);
      }
      if (update.geometryChanged || update.docChanged) this.schedule();
    }

    // Layout may not be read during an update.
    schedule() {
      this.view.requestMeasure({ read: this.measure.bind(this), write: this.apply.bind(this) });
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
