import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountMarkdown } from "@/lib/plugins/markdownMounts";
import { MarkdownMounts } from "./MarkdownMounts";

vi.mock("@/components/markdown/MarkdownContent", () => ({
  MarkdownContent: ({ content }: { content: string }) => {
    if (content === "broken") throw new Error("another plugin's step");
    return <p>drawn: {content}</p>;
  },
}));

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("MarkdownMounts", () => {
  it("shows an error in place of markdown that throws, and draws the element's next mount", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const [el, other] = [document.createElement("div"), document.createElement("div")];
    document.body.append(el, other);
    render(<MarkdownMounts />);

    let dispose = () => {};
    let disposeOther = () => {};
    act(() => {
      dispose = mountMarkdown({ el, markdown: "broken" });
      disposeOther = mountMarkdown({ el: other, markdown: "healthy" });
    });
    expect(el.textContent).toBe("Glyph could not display this content.");
    expect(screen.getByText("drawn: healthy")).toBeInTheDocument();

    act(() => {
      dispose();
      dispose = mountMarkdown({ el, markdown: "fixed" });
    });
    expect(el.textContent).toBe("drawn: fixed");

    act(() => {
      dispose();
      disposeOther();
    });
    expect(el.textContent).toBe("");
  });
});
