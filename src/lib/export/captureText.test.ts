import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareCaptureText } from "./captureText";

// The DOM here computes no style: it is stubbed, and the WebKit smoke test
// (pdfCapture.spec.ts) runs the real one, and html2canvas after it.
describe("prepareCaptureText", () => {
  const computed = new Map<Element, Partial<CSSStyleDeclaration>>();
  const inherited = {
    display: "inline",
    unicodeBidi: "normal",
    direction: "ltr",
    letterSpacing: "normal",
    textDecorationLine: "none",
    textDecorationColor: "rgb(0, 0, 0)",
  };
  let block: HTMLElement;

  /** A block as the document styles it: its line takes its direction from its text. */
  function mount(html: string, style: Partial<CSSStyleDeclaration> = {}) {
    block.innerHTML = html;
    computed.set(block, { display: "block", unicodeBidi: "plaintext", ...style });
    return block;
  }

  const wrappers = () => Array.from(block.querySelectorAll<HTMLElement>("span[style]"));

  beforeEach(() => {
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      (node) => ({ ...inherited, ...computed.get(node) }) as CSSStyleDeclaration,
    );
    block = document.createElement("p");
    document.body.append(block);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    computed.clear();
    block.remove();
  });

  it("gives each run of a line the direction the line's text gives it", () => {
    mount("متن <strong>پررنگ</strong> (پایان)");
    prepareCaptureText(document, block);
    expect(wrappers().map((span) => [span.textContent, span.style.direction])).toEqual([
      ["متن ", "rtl"],
      ["پررنگ", "rtl"],
      [" (پایان)", "rtl"],
    ]);
    // Around the text alone: the line holds what it held.
    expect(block.textContent).toBe("متن پررنگ (پایان)");
    expect(block.querySelector("strong > span")).not.toBeNull();
  });

  it("leaves a run whose element already has the direction of its line", () => {
    mount("متن <strong>پررنگ</strong>", { direction: "rtl" });
    computed.set(block.querySelector("strong")!, { direction: "rtl" });
    const html = block.innerHTML;
    prepareCaptureText(document, block);
    expect(block.innerHTML).toBe(html);
  });

  it("reads a line's direction past the text that sets its own", () => {
    // Code is set apart from the line, and a box in the line is one object in it.
    mount('<code>npm</code> <span class="box">x</span> را اجرا کنید');
    computed.set(block.querySelector("code")!, { unicodeBidi: "isolate" });
    computed.set(block.querySelector(".box")!, { display: "inline-block" });
    prepareCaptureText(document, block);
    expect(wrappers().map((span) => span.textContent)).toEqual([" را اجرا کنید"]);
    expect(wrappers()[0].style.direction).toBe("rtl");
  });

  it("leaves the text of a drawing in the line alone", () => {
    mount("متن <svg><text>شکل</text></svg>");
    prepareCaptureText(document, block);
    expect(wrappers().map((span) => span.textContent)).toEqual(["متن "]);
  });

  it("gives a block within a block the direction of its own text", () => {
    mount("<ul><li>English<ul><li>فارسی</li></ul></li></ul>", { unicodeBidi: "normal" });
    for (const list of block.querySelectorAll("ul")) computed.set(list, { display: "block" });
    for (const item of block.querySelectorAll("li")) {
      computed.set(item, { display: "list-item", unicodeBidi: "plaintext" });
    }
    prepareCaptureText(document, block);
    expect(wrappers().map((span) => [span.textContent, span.style.direction])).toEqual([
      ["فارسی", "rtl"],
    ]);
  });

  it("sets a joined script's tracked text untracked, and leaves any other tracked", () => {
    mount("سرفصل <em>Title</em>", { direction: "rtl", letterSpacing: "-0.96px" });
    computed.set(block.querySelector("em")!, { direction: "rtl", letterSpacing: "-0.96px" });
    prepareCaptureText(document, block);
    expect(wrappers().map((span) => [span.textContent, span.style.letterSpacing])).toEqual([
      ["سرفصل ", "0px"],
    ]);
  });

  it("keeps the line through a run it wraps", () => {
    mount("<del>خط خورده</del>");
    computed.set(block.querySelector("del")!, {
      textDecorationLine: "line-through",
      textDecorationColor: "rgb(1, 2, 3)",
    });
    prepareCaptureText(document, block);
    const [run] = wrappers();
    expect(run.style.textDecorationLine).toBe("line-through");
    expect(run.style.textDecorationColor).toBe("rgb(1, 2, 3)");
  });
});
