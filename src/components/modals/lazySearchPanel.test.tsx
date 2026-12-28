import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SEARCH_OPTIONS, EMPTY_SEARCH_RESULTS } from "@/lib/workspaceSearch";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { SearchPanel } from "./lazySearchPanel";

vi.mock("./SearchPanel", () => ({
  SearchPanel: ({ open }: { open: boolean }) => (
    <div data-testid="search-panel">{open ? "open" : "closed"}</div>
  ),
}));

const defaultProps = {
  query: "",
  options: DEFAULT_SEARCH_OPTIONS,
  results: EMPTY_SEARCH_RESULTS,
  searching: false,
  failed: false,
  onQueryChange: vi.fn(),
  onToggleOption: vi.fn(),
  onClose: vi.fn(),
};

describe("lazySearchPanel", { timeout: CHUNK_LOAD_TIMEOUT_MS }, () => {
  it("loads the panel on its first open and keeps it once closed", async () => {
    const { container, rerender } = render(<SearchPanel {...defaultProps} open={false} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<SearchPanel {...defaultProps} open />);
    expect(
      await screen.findByText("open", undefined, { timeout: CHUNK_LOAD_TIMEOUT_MS }),
    ).toBeInTheDocument();
    rerender(<SearchPanel {...defaultProps} open={false} />);
    expect(screen.getByTestId("search-panel")).toHaveTextContent("closed");
  });
});
