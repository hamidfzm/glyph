import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lineDirection, type Place, prepareCaptureText, runDirections } from "./captureText";

type Direction = "ltr" | "rtl";
type Run = [direction: Direction, text: string];

/**
 * Where a page puts the characters of a line: its runs along the line's own
 * direction, the characters of each along the run's.
 */
function laidOut(runs: Run[], base: Direction, row = 0): Place[] {
  const length = runs.reduce((sum, [, text]) => sum + text.length, 0);
  let edge = base === "rtl" ? length : 0;
  return runs.flatMap(([direction, text]) => {
    const start = base === "rtl" ? edge - text.length : edge;
    edge += base === "rtl" ? -text.length : text.length;
    return Array.from({ length: text.length }, (_, i) => {
      const slot = direction === "rtl" ? start + text.length - 1 - i : start + i;
      return { x: slot * 10 + 5, y: row * 20 + 10, height: 20 };
    });
  });
}

describe("runDirections", () => {
  it("finds a left-to-right phrase in a right-to-left line, brackets and all", () => {
    const runs: Run[] = [
      ["rtl", "با "],
      ["ltr", "React (v19)"],
      ["rtl", " است"],
    ];
    expect(runDirections(laidOut(runs, "rtl"), "rtl")).toEqual(
      runs.flatMap(([direction, text]) => Array.from(text, () => direction)),
    );
  });

  it("finds a right-to-left word in a left-to-right line", () => {
    const runs: Run[] = [
      ["ltr", "The word ("],
      ["rtl", "کلمه"],
      ["ltr", ") means word."],
    ];
    expect(runDirections(laidOut(runs, "ltr"), "ltr")).toEqual(
      runs.flatMap(([direction, text]) => Array.from(text, () => direction)),
    );
  });

  // A right-to-left line wraps from its left end to the right end of the next row.
  it("reads no run into the step from one row to the next", () => {
    const places = [
      ...laidOut([["rtl", "خط یک "]], "rtl", 0),
      ...laidOut([["rtl", "خط دو"]], "rtl", 1),
    ];
    expect(new Set(runDirections(places, "rtl"))).toEqual(new Set(["rtl"]));
  });

  it("leaves a character the page drew nowhere in the line's direction", () => {
    const [a, b, c] = laidOut([["ltr", "abc"]], "rtl");
    expect(runDirections([a, undefined, b, c], "rtl")).toEqual(["ltr", "rtl", "ltr", "ltr"]);
  });
});

describe("lineDirection", () => {
  it("takes the direction of the first letter, past digits and punctuation", () => {
    expect(lineDirection("(1) متن text")).toBe("rtl");
    expect(lineDirection("12. Text متن")).toBe("ltr");
    expect(lineDirection("123 (…)")).toBe("ltr");
  });

  // U+200F, U+061C and U+200E, which a page reads as it does a letter.
  it("takes the direction of a direction mark before any letter", () => {
    const mark = (code: number) => String.fromCharCode(code);
    expect(lineDirection(`${mark(0x200f)}API (v2) است`)).toBe("rtl");
    expect(lineDirection(`${mark(0x061c)}API`)).toBe("rtl");
    expect(lineDirection(`${mark(0x200e)}فارسی text`)).toBe("ltr");
  });
});

// The DOM here computes no style and lays nothing out: both are stubbed, and
// the WebKit smoke test (pdfCapture.spec.ts) runs the real ones, and
// html2canvas after them.
describe("prepareCaptureText", () => {
  const computed = new Map<Element, Partial<CSSStyleDeclaration>>();
  const places = new Map<Text, Place[]>();
  const inherited = {
    display: "inline",
    unicodeBidi: "normal",
    direction: "ltr",
    letterSpacing: "normal",
    textDecorationLine: "none",
    textDecorationColor: "rgb(0, 0, 0)",
  };
  let measured: number;
  let block: HTMLElement;

  /** A block as the document styles it: its line takes its direction from its text. */
  function mount(html: string, style: Partial<CSSStyleDeclaration> = {}) {
    block.innerHTML = html;
    computed.set(block, { display: "block", unicodeBidi: "plaintext", ...style });
  }

  function textsOf(root: Element): Text[] {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    return texts;
  }

  /** Lays the given text nodes out as one row of a line. */
  function lay(texts: Text[], runs: Run[], base: Direction, row = 0) {
    const line = laidOut(runs, base, row);
    let read = 0;
    for (const text of texts) {
      places.set(text, line.slice(read, read + text.data.length));
      read += text.data.length;
    }
    expect(read).toBe(line.length);
  }

  const wrappers = () =>
    Array.from(block.querySelectorAll<HTMLElement>("span[style]"), (span) => [
      span.textContent,
      span.style.direction,
    ]);

  beforeEach(() => {
    measured = 0;
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      (node) => ({ ...inherited, ...computed.get(node) }) as CSSStyleDeclaration,
    );
    let at: [Text, number];
    const placeAt = () => places.get(at[0])?.[at[1]];
    vi.spyOn(document, "createRange").mockReturnValue({
      setStart: (text: Text, offset: number) => {
        at = [text, offset];
      },
      setEnd: () => undefined,
      getClientRects: () => {
        measured++;
        const place = placeAt();
        if (!place) return [];
        const { x, y, height } = place;
        // As WebKit answers: an empty box elsewhere, then the character's own.
        return [
          { left: -500, width: 0, top: 0, height: 0 },
          { left: x - 5, width: 10, top: y - height / 2, height },
        ];
      },
    } as unknown as Range);
    block = document.createElement("p");
    document.body.append(block);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    computed.clear();
    places.clear();
    block.remove();
  });

  it("gives a phrase of the other direction a direction of its own", () => {
    mount("این با React (v19) است", { direction: "rtl" });
    lay(
      textsOf(block),
      [
        ["rtl", "این با "],
        ["ltr", "React (v19)"],
        ["rtl", " است"],
      ],
      "rtl",
    );
    prepareCaptureText(document, block);
    expect(wrappers()).toEqual([["React (v19)", "ltr"]]);
    // Around the text alone: the line holds what it held.
    expect(block.textContent).toBe("این با React (v19) است");
  });

  it("gives a line the direction of its text where its element has another", () => {
    mount("متن <strong>پررنگ</strong> (پایان)");
    lay(textsOf(block), [["rtl", "متن پررنگ (پایان)"]], "rtl");
    prepareCaptureText(document, block);
    expect(wrappers()).toEqual([
      ["متن ", "rtl"],
      ["پررنگ", "rtl"],
      [" (پایان)", "rtl"],
    ]);
    expect(block.querySelector("strong > span")).not.toBeNull();
  });

  it("leaves a line its element already draws as the page does", () => {
    mount("متن <strong>پررنگ</strong>", { direction: "rtl" });
    computed.set(block.querySelector("strong")!, { direction: "rtl" });
    lay(textsOf(block), [["rtl", "متن پررنگ"]], "rtl");
    const html = block.innerHTML;
    prepareCaptureText(document, block);
    expect(block.innerHTML).toBe(html);
  });

  it("asks the page for no place in a line of left-to-right text alone", () => {
    mount("An English line (with brackets).");
    const html = block.innerHTML;
    prepareCaptureText(document, block);
    expect(block.innerHTML).toBe(html);
    expect(measured).toBe(0);
  });

  it("asks the page for no place in a right-to-left line with no letter of the other", () => {
    mount("متن فارسی (با پرانتز) و ۱۲ یا 2024.", { direction: "rtl" });
    const html = block.innerHTML;
    prepareCaptureText(document, block);
    expect(block.innerHTML).toBe(html);
    expect(measured).toBe(0);
  });

  // Read as one line, the second would be left-to-right, and its phrase cut short.
  it("takes each line of a block by its own text", () => {
    mount("English line.<br>خط با React (v19) است.", { direction: "rtl" });
    const [, second] = textsOf(block);
    lay(
      [second],
      [
        ["rtl", "خط با "],
        ["ltr", "React (v19)"],
        ["rtl", " است."],
      ],
      "rtl",
      1,
    );
    prepareCaptureText(document, block);
    expect(wrappers()).toEqual([
      ["English line.", "ltr"],
      ["React (v19)", "ltr"],
    ]);
  });

  // A letter's marks and the halves of a flag have no place of their own.
  it("never cuts a letter from its marks, or a flag in two", () => {
    const [word, flag] = ["بِسْمِ", "🇮🇷"];
    mount(`The ${word} ${flag} word`);
    lay(
      textsOf(block),
      [
        ["ltr", "The "],
        ["rtl", word],
        ["ltr", ` ${flag} word`],
      ],
      "ltr",
    );
    const [text] = textsOf(block);
    const line = places.get(text)!;
    const isJoined = (at: number) =>
      /\p{M}/u.test(text.data[at]) ||
      (at > text.data.indexOf(flag) && at < text.data.indexOf(flag) + flag.length);
    for (let at = 1; at < line.length; at++) if (isJoined(at)) line[at] = line[at - 1];
    prepareCaptureText(document, block);
    expect(wrappers()).toEqual([[word, "rtl"]]);
    expect(block.textContent).toBe(`The ${word} ${flag} word`);
  });

  it("still keeps an emoji whole in an engine that cannot tell a character", () => {
    vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });
    const text = "متن ok 😀 است";
    mount(text, { direction: "rtl" });
    lay(
      textsOf(block),
      [
        ["rtl", "متن "],
        ["ltr", "ok"],
        ["rtl", " 😀 است"],
      ],
      "rtl",
    );
    prepareCaptureText(document, block);
    vi.unstubAllGlobals();
    expect(wrappers()).toEqual([["ok", "ltr"]]);
    expect(block.textContent).toBe(text);
  });

  it("reads a line past the text that sets its own direction", () => {
    // Code is set apart from the line, and a box in the line is one object in it.
    mount('<code>npm</code> <span class="box">x</span> را اجرا کنید');
    computed.set(block.querySelector("code")!, { unicodeBidi: "isolate" });
    computed.set(block.querySelector(".box")!, { display: "inline-block" });
    // The space between the two collapses: the page draws it nowhere.
    const [, , , line] = textsOf(block);
    lay([line], [["rtl", " را اجرا کنید"]], "rtl");
    prepareCaptureText(document, block);
    expect(wrappers()).toEqual([[" را اجرا کنید", "rtl"]]);
  });

  it("leaves the text of a drawing in the line alone", () => {
    mount("متن <svg><text>شکل</text></svg>");
    lay([textsOf(block)[0]], [["rtl", "متن "]], "rtl");
    prepareCaptureText(document, block);
    expect(wrappers()).toEqual([["متن ", "rtl"]]);
  });

  it("gives a block within a block the direction of its own text", () => {
    mount("<ul><li>English<ul><li>فارسی</li></ul></li></ul>", { unicodeBidi: "normal" });
    for (const list of block.querySelectorAll("ul")) computed.set(list, { display: "block" });
    for (const item of block.querySelectorAll("li")) {
      computed.set(item, { display: "block", unicodeBidi: "plaintext" });
    }
    lay([textsOf(block)[1]], [["rtl", "فارسی"]], "rtl", 1);
    prepareCaptureText(document, block);
    expect(wrappers()).toEqual([["فارسی", "rtl"]]);
  });

  it("sets a joined script's tracked text untracked, and leaves any other tracked", () => {
    mount("سرفصل Title", { direction: "rtl", letterSpacing: "-0.96px" });
    lay(
      textsOf(block),
      [
        ["rtl", "سرفصل "],
        ["ltr", "Title"],
      ],
      "rtl",
    );
    prepareCaptureText(document, block);
    const spans = Array.from(block.querySelectorAll<HTMLElement>("span[style]"));
    expect(spans.map((span) => [span.textContent, span.style.letterSpacing])).toEqual([
      ["سرفصل ", "0px"],
      ["Title", ""],
    ]);
  });

  it("keeps the line through a run it wraps", () => {
    // Spelled apart: the stylesheet's build reads this file too, and makes a
    // class of any word it knows as one.
    const struck = ["line", "through"].join("-");
    mount("<del>خط خورده</del>");
    computed.set(block.querySelector("del")!, {
      textDecorationLine: struck,
      textDecorationColor: "rgb(1, 2, 3)",
    });
    lay(textsOf(block), [["rtl", "خط خورده"]], "rtl");
    prepareCaptureText(document, block);
    const [run] = Array.from(block.querySelectorAll<HTMLElement>("span[style]"));
    expect(run.style.textDecorationLine).toBe(struck);
    expect(run.style.textDecorationColor).toBe("rgb(1, 2, 3)");
  });
});
