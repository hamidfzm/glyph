import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { readNoteCached } from "@/lib/noteContentCache";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { expectConsole } from "@/test/consoleGuard";
import { MarkdownContent } from "./MarkdownContent";

vi.mock("@/lib/noteContentCache", () => ({ readNoteCached: vi.fn() }));

const MESSAGE = "Glyph could not display this content.";
const PATHS = Array.from({ length: 12 }, (_, i) => `/w/${i}.md`);

/** A note whose link to the next one is in `levels` nested blocks. The link and its text are a level each. */
const note = (index: number, levels: number) =>
  `${"<div>".repeat(levels)}<a data-wikilink="${index + 1}" data-wikilink-path="/w/${index + 1}.md">to ${index + 1}</a>`;

/** Open `count` previews, each from the link in the last. */
async function stack(count: number, levels: number) {
  vi.mocked(readNoteCached).mockImplementation(async (path) => note(PATHS.indexOf(path), levels));
  render(<MarkdownContent content={note(0, levels)} workspaceFiles={PATHS} />);
  for (let i = 1; i <= count; i++) {
    fireEvent.mouseEnter(screen.getByText(`to ${i}`));
    await act(() => vi.advanceTimersByTimeAsync(400));
  }
}

// The preview loads on the first hover, which the fake clock would not wait for.
beforeAll(async () => {
  await import("./WikilinkPreview");
}, CHUNK_LOAD_TIMEOUT_MS);
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("refuses a preview once the notes it is stacked on are too deep together", async () => {
  expectConsole(/Nested more than 160 levels/);
  await stack(2, 155);
  expect(screen.getAllByRole("dialog")).toHaveLength(2);
  expect(screen.getByText("to 2")).toBeInTheDocument();
  expect(screen.getByText(MESSAGE)).toBeInTheDocument();
  expect(screen.queryByText("to 3")).not.toBeInTheDocument();
});

it("shows a note nested up to the limit from a link just as deep", async () => {
  await stack(1, 158);
  expect(screen.getByText("to 2")).toBeInTheDocument();
});

it("stacks previews of ordinary notes", async () => {
  await stack(10, 2);
  expect(screen.getAllByRole("dialog")).toHaveLength(10);
  expect(screen.getByText("to 11")).toBeInTheDocument();
});
