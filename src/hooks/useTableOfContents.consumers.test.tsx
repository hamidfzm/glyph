import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OutlineSection } from "@/components/layout/OutlineSection";
import { MarkdownContent } from "@/components/markdown/MarkdownContent";
import { buildTocElement } from "@/lib/export/toc";
import { useActiveHeading } from "./useActiveHeading";
import { useTableOfContents } from "./useTableOfContents";

// The outline joined to the document it describes, as a window holds them.
function OutlinedDocument({ content, onToc }: { content: string; onToc?: (toc: Element) => void }) {
  const { entries, readEntries } = useTableOfContents({ content, path: "/a.md" });
  const activeId = useActiveHeading(entries);
  return (
    <>
      <OutlineSection entries={entries} activeId={activeId} />
      <main>
        <MarkdownContent content={content} />
      </main>
      <button type="button" onClick={() => onToc?.(buildTocElement(readEntries()))}>
        Build contents
      </button>
    </>
  );
}

const CONTENT = [
  "# [Setup](./setup.md)",
  "# _Draft_ notes",
  "# R&amp;D",
  "# The `cli` **flag**",
  "Plain\n=====",
  "# Plain",
].join("\n\n");
const ROWS = ["Setup", "Draft notes", "R&D", "The cli flag", "Plain", "Plain"];

const rows = () => Array.from(document.querySelectorAll<HTMLElement>(".outline-item"));
const headings = () => Array.from(document.querySelectorAll<HTMLElement>("main h1, main h2"));

describe("what the outline leads to", () => {
  let observed: Element[];
  let intersect: (target: Element) => void;

  beforeEach(() => {
    observed = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: (seen: { isIntersecting: boolean; target: Element }[]) => void) {
          intersect = (target) => callback([{ isIntersecting: true, target }]);
        }
        observe = (element: Element) => observed.push(element);
        disconnect = () => {
          observed = [];
        };
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("scrolls to the heading of the row clicked", () => {
    const scrolled = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
    render(<OutlinedDocument content={CONTENT} />);
    expect(rows().map((row) => row.textContent)).toEqual(ROWS);
    for (const row of rows()) fireEvent.click(row);
    expect(scrolled.mock.instances).toEqual(headings());
    scrolled.mockRestore();
  });

  it("highlights the row of the heading on screen", () => {
    render(<OutlinedDocument content={CONTENT} />);
    expect(observed).toEqual(headings());
    act(() => intersect(headings()[5]));
    const highlighted = rows().map((row) =>
      row.className.includes("bg-[var(--glyph-accent-soft)]"),
    );
    expect(highlighted).toEqual([false, false, false, false, false, true]);
  });

  it("watches the headings on screen after an edit that replaces their elements", () => {
    const content = "# Top\n\n<div>\n\n## In a div\n\n</div>";
    const { rerender } = render(<OutlinedDocument content={content} />);
    rerender(<OutlinedDocument content={`<div>\n\nNew\n\n</div>\n\n${content}`} />);
    expect(observed).toEqual(headings());
    expect(observed).toHaveLength(2);
  });

  it("builds a table of contents whose links resolve", () => {
    const onToc = vi.fn<(toc: Element) => void>();
    render(<OutlinedDocument content={CONTENT} onToc={onToc} />);
    fireEvent.click(screen.getByRole("button", { name: "Build contents" }));
    const links = Array.from(onToc.mock.calls[0][0].querySelectorAll("a"));
    expect(links.map((link) => link.textContent)).toEqual(ROWS);
    const targets = links.map((link) => document.getElementById(link.hash.slice(1)));
    expect(targets).toEqual(headings());
  });
});
