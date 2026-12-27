import { containsRtlText, isRtlText } from "@/lib/textDirection";

type Direction = "ltr" | "rtl";

/** The middle of the box the page drew a character in, and the box's height. */
export interface Place {
  x: number;
  y: number;
  height: number;
}

/**
 * The direction of the run each character of a line lies in, read from where
 * the page put it. Within a run, each character sits beside the one before it:
 * to its right in a left-to-right run, to its left in a right-to-left one.
 * From one run to the next the step follows the line's own direction, so a
 * step against it is always inside a run of the other. A character with no
 * place (collapsed white space) is drawn nowhere and keeps the line's.
 */
export function runDirections(places: (Place | undefined)[], base: Direction): Direction[] {
  const against = base === "rtl" ? 1 : -1;
  const other = base === "rtl" ? "ltr" : "rtl";
  const placed = places.flatMap((place, at) => (place ? [{ ...place, at }] : []));
  // Never from one row of a wrapped line to the next.
  const stepsAgainst = (from: Place | undefined, to: Place | undefined) =>
    from !== undefined &&
    to !== undefined &&
    Math.abs(to.y - from.y) < Math.min(from.height, to.height) / 2 &&
    Math.sign(to.x - from.x) === against;
  const directions = places.map(() => base);
  placed.forEach((place, i) => {
    if (stepsAgainst(placed[i - 1], place) || stepsAgainst(place, placed[i + 1])) {
      directions[place.at] = other;
    }
  });
  return directions;
}

// U+200E, U+200F and U+061C: no letters, and each sets a direction as one does.
const MARKS = new Map<string, Direction>([
  [String.fromCharCode(0x200e), "ltr"],
  [String.fromCharCode(0x200f), "rtl"],
  [String.fromCharCode(0x061c), "rtl"],
]);

/** The direction a line takes from its text: that of its first letter or direction mark. */
export function lineDirection(text: string): Direction {
  for (const char of text) {
    const mark = MARKS.get(char);
    if (mark) return mark;
    if (/\p{L}/u.test(char)) return isRtlText(char) ? "rtl" : "ltr";
  }
  return "ltr";
}

const holdsLtrLetter = (text: string) =>
  Array.from(text.matchAll(/\p{L}/gu)).some(([letter]) => !containsRtlText(letter));

let segmenter: Intl.Segmenter | undefined;

/**
 * What a page draws as one: a letter with its marks, a flag, an emoji. Cut
 * inside one, it is drawn in pieces. An engine too old to tell gets code
 * points, which keeps an emoji whole at least.
 */
function charactersOf(data: string): { index: number; segment: string }[] {
  if (typeof Intl.Segmenter === "function") {
    segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(segmenter.segment(data));
  }
  let index = 0;
  return Array.from(data, (segment) => {
    index += segment.length;
    return { index: index - segment.length, segment };
  });
}

interface Run {
  start: number;
  end: number;
  direction: Direction;
}

// html2canvas draws a run of text from the style of the element that holds it,
// word by word, and reads two things there that the page does not draw by:
// - `direction`. The page orders a line by its text: a block styled
//   `unicode-bidi: plaintext` takes its line's direction from the text, and an
//   English phrase in a Persian line runs the other way. Drawn in the
//   element's direction instead, a word sits a space off and a bracket is
//   mirrored.
// - `letter-spacing`. Tracked text is drawn letter by letter, which takes the
//   letters of a joined script apart.
// A span with no `unicode-bidi` of its own moves nothing in a line, so one
// around such a run carries the right values to html2canvas.
export function prepareCaptureText(doc: Document, clone: HTMLElement): void {
  // The clone lives in html2canvas's iframe, which always has a window.
  const view = doc.defaultView!;
  const style = (el: Element) => view.getComputedStyle(el);
  // A line break ends a line: it stands in the list as `null`.
  const textsIn = (root: Element, enters: (el: Element) => boolean) => {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        if (node.nodeType === Node.TEXT_NODE || node.nodeName === "BR") {
          return NodeFilter.FILTER_ACCEPT;
        }
        // Never into a drawing, which can hold no span.
        const isEntered = (node as Element).localName !== "svg" && enters(node as Element);
        return isEntered ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_REJECT;
      },
    });
    const texts: (Text | null)[] = [];
    while (walker.nextNode()) {
      texts.push(
        walker.currentNode.nodeType === Node.TEXT_NODE ? (walker.currentNode as Text) : null,
      );
    }
    return texts;
  };
  // A block's own line: neither a box within it (inline math), nor text that
  // sets its direction apart (code, a block of its own).
  const isInLine = (el: Element) => {
    const { display, unicodeBidi } = style(el);
    return display === "inline" && unicodeBidi === "normal";
  };
  const range = doc.createRange();
  const placeOf = (text: Text, start: number, end: number): Place | undefined => {
    range.setStart(text, start);
    range.setEnd(text, end);
    // The widest: WebKit adds an empty box at the end of the run before.
    const [box] = Array.from(range.getClientRects()).sort((a, b) => b.width - a.width);
    return box && { x: box.left + box.width / 2, y: box.top + box.height / 2, height: box.height };
  };

  // All reads before any write, so the clone restyles once, not per run.
  const runsOf = new Map<Text, Run[]>();
  const readLine = (line: Text[], base: Direction) => {
    const whole = line.map((text) => text.data).join("");
    // Nothing in it runs the other way: numbers do, and are drawn the same in either.
    if (base === "rtl" ? !holdsLtrLetter(whole) : !containsRtlText(whole)) {
      for (const text of line) {
        runsOf.set(text, [{ start: 0, end: text.data.length, direction: base }]);
      }
      return;
    }
    const drawn = line.flatMap((text) =>
      charactersOf(text.data).map(({ index, segment }) => ({
        text,
        start: index,
        end: index + segment.length,
      })),
    );
    const places = drawn.map(({ text, start, end }) => placeOf(text, start, end));
    runDirections(places, base).forEach((direction, i) => {
      const { text, start, end } = drawn[i];
      const runs = runsOf.get(text) ?? [];
      const last = runs.at(-1);
      if (last?.direction === direction) last.end = end;
      else runs.push({ start, end, direction });
      runsOf.set(text, runs);
    });
  };
  for (const block of [clone, ...clone.querySelectorAll("*")]) {
    if (style(block).unicodeBidi !== "plaintext") continue;
    let line: Text[] = [];
    for (const text of [...textsIn(block, isInLine), null]) {
      if (text !== null) {
        line.push(text);
        continue;
      }
      readLine(line, lineDirection(line.map((part) => part.data).join("")));
      line = [];
    }
  }
  const wraps = textsIn(clone, () => true).flatMap((text) => {
    if (text === null) return [];
    // A text node under the clone has a parent.
    const held = style(text.parentElement!);
    // Text in no block's line (code, a box in a line) is a line of its own.
    if (!runsOf.has(text)) readLine([text], held.direction as Direction);
    const isTracked = !["normal", "0px"].includes(held.letterSpacing);
    // Not inherited, and html2canvas draws a run's line from its own element.
    const { textDecorationLine, textDecorationColor } = held;
    const line = { textDecorationLine, textDecorationColor };
    // Read above or just now: every text has its runs.
    const found = runsOf.get(text)!.flatMap((run) => {
      const drawn = text.data.slice(run.start, run.end);
      const isJoined = isTracked && containsRtlText(drawn);
      const isAsHeld = run.direction === held.direction && !isJoined;
      return drawn.trim() === "" || isAsHeld ? [] : [{ text, ...run, isJoined, line }];
    });
    // From the end, so each cut leaves the starts before it where they were.
    return found.reverse();
  });

  for (const { text, start, end, direction, isJoined, line } of wraps) {
    const run = text.splitText(start);
    if (end - start < run.data.length) run.splitText(end - start);
    const span = doc.createElement("span");
    Object.assign(span.style, { direction, ...line });
    if (isJoined) span.style.letterSpacing = "0";
    run.replaceWith(span);
    span.append(run);
  }
}
