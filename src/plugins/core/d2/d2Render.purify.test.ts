// @vitest-environment jsdom
// The real DOMPurify, which needs jsdom's spec-compliant parser, on markup the
// compiler does not write, so it comes from a fixture.
import { beforeEach, describe, expect, it, vi } from "vitest";

const renderSvg = vi.fn();

vi.mock("@d2lang/d2", () => ({
  D2: class {
    compile = () => Promise.resolve({ diagram: {}, renderOptions: {} });
    render = (...args: unknown[]) => renderSvg(...args);
  },
}));

import { renderD2 } from "./d2Render";

const OWN_STYLES = [
  ".d2-1 .text{font-family:d2-1-font-regular}",
  ".dots-overlay{mix-blend-mode:multiply}",
];

// Made-up markup in the general shape of a D2 diagram: a nested <svg>, two
// stylesheets with pattern <defs> between and after them, a shape with its
// text, and a mask.
const DIAGRAM = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">',
  '<svg class="d2-1 d2-svg" width="200" height="100" viewBox="0 0 200 100">',
  '<rect x="0" y="0" width="200" height="100" class=" fill-N7"></rect>',
  `<style type="text/css">${OWN_STYLES[0]}</style>`,
  '<defs><pattern id="streaks-d2-1"><path d="M0 0L4 4"></path></pattern></defs>',
  `<style type="text/css">${OWN_STYLES[1]}</style>`,
  '<defs><pattern id="dots-d2-1"><g><rect></rect></g></pattern></defs>',
  '<g class="eA=="><g class="shape"><rect class="shape"></rect></g><text class="text-bold">After</text></g>',
  '<mask id="d2-1"><rect fill="white"></rect></mask>',
  "</svg></svg>",
].join("");

// The diagram is put in the page through innerHTML, so it is read back the same way.
function parse(svg: string): Document {
  return new DOMParser().parseFromString(svg, "text/html");
}

function styles(page: Document): (string | null)[] {
  return Array.from(page.querySelectorAll("style"), (el) => el.textContent);
}

describe("renderD2 with the real sanitizer", () => {
  beforeEach(() => {
    renderSvg.mockReset();
  });

  it("keeps the diagram: its shapes, its text and the stylesheets D2 wrote", async () => {
    renderSvg.mockResolvedValue(DIAGRAM);
    const page = parse(await renderD2("x: Dots; y: After", false));
    expect(page.body.childNodes).toHaveLength(1);
    expect(page.querySelector("body > svg > svg.d2-svg")).not.toBeNull();
    expect(styles(page)).toEqual(OWN_STYLES);
    expect(page.querySelector("text")?.textContent).toBe("After");
    expect(page.querySelector("mask#d2-1 rect")).not.toBeNull();
  });

  // DOMPurify sanitizes what comes beside the SVG as HTML and would return it.
  it("returns the diagram and nothing beside it", async () => {
    const beside = '<img name="chart" src="https://example.com/a.png"><form name="survey">F</form>';
    renderSvg.mockResolvedValue(`${DIAGRAM}${beside}`);
    const page = parse(await renderD2("x: Dots; y: Beside", false));
    expect(page.body.childNodes).toHaveLength(1);
    expect(Array.from(page.body.children, (el) => el.localName)).toEqual(["svg"]);
    expect(page.querySelector("img, form, [name]")).toBeNull();
    expect(styles(page)).toEqual(OWN_STYLES);
  });
});
