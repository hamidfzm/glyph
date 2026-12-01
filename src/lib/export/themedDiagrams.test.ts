import { afterEach, describe, expect, it, vi } from "vitest";
import { type BlockDraw, blockDraws } from "@/lib/plugins/blockDraws";
import { PLUGIN_RENDER_TIMEOUT_MS } from "@/lib/plugins/staticRenderers";
import { DIAGRAM_THEME_CSS, drawDiagrams, pairDiagrams } from "./themedDiagrams";

function askedTheme(el: Element): string | undefined {
  return el.parentElement?.dataset.renderTheme;
}

const drawAsked: BlockDraw = (el) => {
  const diagram = document.createElement("div");
  diagram.dataset.drawnTheme = askedTheme(el);
  diagram.append(String(askedTheme(el)));
  el.replaceChildren(diagram);
};

const ON_SCREEN = '<div data-drawn-theme="dark">on screen</div>';

/** A live block showing `shown`, recorded to draw with `draw`, and its clone. */
function setup(draw: BlockDraw | null, shown = ON_SCREEN) {
  const live = document.createElement("div");
  live.innerHTML = `<div data-fenced-language="mermaid"><div>${shown}</div></div>`;
  const slot = live.querySelector("[data-fenced-language] > div") as Element;
  if (draw) blockDraws.set(slot, draw);
  return { live, clone: live.cloneNode(true) as Element };
}

/** The renderings in `root`, each with the theme it stands for. */
function renderings(root: Element): [string | null, string | null][] {
  const block = root.querySelector("[data-fenced-language]") as Element;
  return Array.from(block.children, (el) => [el.getAttribute("data-render-theme"), el.textContent]);
}

const KEPT = [[null, "on screen"]];
const DRAWN = [
  ["light", "light"],
  ["dark", "dark"],
];

async function draw(...args: Parameters<typeof setup>) {
  const { live, clone } = setup(...args);
  await drawDiagrams(pairDiagrams(live, clone), ["light", "dark"]);
  return renderings(clone);
}

afterEach(() => {
  vi.useRealTimers();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document.documentElement.className = "";
});

describe("drawDiagrams", () => {
  it("replaces the cloned diagram with one rendering per theme, and leaves the live one", async () => {
    const { live, clone } = setup(drawAsked);
    await drawDiagrams(pairDiagrams(live, clone), ["light", "dark"]);
    expect(renderings(clone)).toEqual(DRAWN);
    expect(renderings(live)).toEqual(KEPT);
  });

  it("draws every diagram in its own block, past the blocks it leaves", async () => {
    const blocks = [setup(drawAsked), setup(drawAsked, "<p>on screen</p>"), setup(drawAsked)];
    const live = document.createElement("div");
    const clone = document.createElement("div");
    live.append(...blocks.map((block) => block.live));
    clone.append(...blocks.map((block) => block.clone));

    await drawDiagrams(pairDiagrams(live, clone), ["light", "dark"]);
    expect(blocks.map((block) => renderings(block.clone))).toEqual([DRAWN, KEPT, DRAWN]);
  });

  it("draws only the light rendering when that is all the target shows", async () => {
    const { live, clone } = setup(drawAsked);
    await drawDiagrams(pairDiagrams(live, clone), ["light"]);
    expect(renderings(clone)).toEqual([["light", "light"]]);
  });

  it("leaves the on-screen diagram for a target with no themes", async () => {
    const { live, clone } = setup(drawAsked);
    await drawDiagrams(pairDiagrams(live, clone), []);
    expect(renderings(clone)).toEqual(KEPT);
  });

  it("waits for a render that marks itself busy, and cleans it up after copying it", async () => {
    const cleanup = vi.fn();
    const result = await draw((el, registerCleanup) => {
      el.setAttribute("aria-busy", "true");
      registerCleanup(() => {
        cleanup();
        el.replaceChildren();
      });
      // A second render starting says busy again, which is not done.
      setTimeout(() => el.setAttribute("aria-busy", "true"));
      setTimeout(() => {
        drawAsked(el, registerCleanup);
        el.setAttribute("aria-busy", "false");
      }, 5);
    });
    expect(result).toEqual(DRAWN);
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it("draws the block as it was when it was cloned, whatever the screen shows since", async () => {
    const { live, clone } = setup(drawAsked);
    const pairs = pairDiagrams(live, clone);
    live.replaceChildren();
    await drawDiagrams(pairs, ["light", "dark"]);
    expect(renderings(clone)).toEqual(DRAWN);
  });

  describe("keeps the on-screen diagram when", () => {
    it("a render shows its failure instead of a diagram", async () => {
      const fail: BlockDraw = (el) => {
        el.textContent = "Could not render";
      };
      expect(await draw(fail)).toEqual(KEPT);
    });

    it("only one theme fails to render", async () => {
      const failDark: BlockDraw = (el, registerCleanup) => {
        if (askedTheme(el) === "light") drawAsked(el, registerCleanup);
      };
      expect(await draw(failDark)).toEqual(KEPT);
    });

    it("a render comes out in another theme than the one asked for", async () => {
      const drawDark: BlockDraw = (el) => {
        el.innerHTML = '<div data-drawn-theme="dark">dark</div>';
      };
      expect(await draw(drawDark)).toEqual(KEPT);
    });

    it("the renderer throws, after running its cleanup", async () => {
      const cleanup = vi.fn();
      const fail: BlockDraw = (_el, registerCleanup) => {
        registerCleanup(cleanup);
        throw new Error("boom");
      };
      expect(await draw(fail)).toEqual(KEPT);
      expect(cleanup).toHaveBeenCalledTimes(2);
    });

    it("a render settles only after the deadline, and cleans it up then", async () => {
      vi.useFakeTimers();
      const cleanup = vi.fn();
      const { live, clone } = setup((el, registerCleanup) => {
        el.setAttribute("aria-busy", "true");
        registerCleanup(cleanup);
        setTimeout(() => {
          drawAsked(el, registerCleanup);
          el.setAttribute("aria-busy", "false");
        }, PLUGIN_RENDER_TIMEOUT_MS + 1);
      });
      const pending = drawDiagrams(pairDiagrams(live, clone), ["light", "dark"]);
      await vi.advanceTimersByTimeAsync(PLUGIN_RENDER_TIMEOUT_MS);
      await pending;
      expect(cleanup).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(1);
      expect(renderings(clone)).toEqual(KEPT);
    });
  });

  // Another plugin's renderer, for `mermaid` too, must export as it did before.
  describe("never draws again", () => {
    it.each([
      ["a renderer that does not say which theme it drew in", "<div>on screen</div>"],
      ["markup that says so inside the renderer's output", `<div>${ON_SCREEN}</div>`],
    ])("%s", async (_name, shown) => {
      const drawOther = vi.fn(drawAsked);
      expect(await draw(drawOther, shown)).toEqual(KEPT);
      expect(drawOther).not.toHaveBeenCalled();
    });

    it("a block no mounted renderer draws", async () => {
      expect(await draw(null)).toEqual(KEPT);
    });

    it("a block with nothing in it", async () => {
      const live = document.createElement("div");
      live.innerHTML = '<div data-fenced-language="mermaid"></div>';
      const clone = live.cloneNode(true) as Element;
      await drawDiagrams(pairDiagrams(live, clone), ["light", "dark"]);
      expect(clone.innerHTML).toBe(live.innerHTML);
    });

    it("a block that has rendered nothing yet", async () => {
      const drawOther = vi.fn(drawAsked);
      const { live, clone } = setup(drawOther, "");
      await drawDiagrams(pairDiagrams(live, clone), ["light", "dark"]);
      expect(drawOther).not.toHaveBeenCalled();
    });
  });
});

describe("DIAGRAM_THEME_CSS", () => {
  function shownThemes(): string[] {
    document.head.innerHTML = `<style>${DIAGRAM_THEME_CSS}</style>`;
    document.body.innerHTML =
      '<div data-render-theme="light"></div><div data-render-theme="dark"></div>';
    return Array.from(document.body.children)
      .filter((el) => getComputedStyle(el).display !== "none")
      .map((el) => el.getAttribute("data-render-theme") as string);
  }

  function setMedium(mediaType: string): void {
    (
      window as unknown as { happyDOM: { settings: { device: { mediaType: string } } } }
    ).happyDOM.settings.device.mediaType = mediaType;
  }

  afterEach(() => setMedium("screen"));

  it("shows only the light rendering in a light document", () => {
    expect(shownThemes()).toEqual(["light"]);
  });

  it("shows only the dark rendering in a dark document", () => {
    document.documentElement.classList.add("dark");
    expect(shownThemes()).toEqual(["dark"]);
  });

  it("prints the light rendering from a dark document", () => {
    document.documentElement.classList.add("dark");
    setMedium("print");
    expect(shownThemes()).toEqual(["light"]);
  });
});
