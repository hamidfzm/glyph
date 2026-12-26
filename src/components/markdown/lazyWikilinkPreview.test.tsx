import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { expectConsole } from "@/test/consoleGuard";
import { WikilinkPreview } from "./lazyWikilinkPreview";

const defaultProps = {
  target: "Missing",
  onOpen: vi.fn(),
  onKeepOpen: vi.fn(),
  onClose: vi.fn(),
};

it(
  "shows the preview once it has loaded",
  async () => {
    render(<WikilinkPreview {...defaultProps} anchor={document.createElement("a")} />);
    expect(
      await screen.findByRole("dialog", { name: "Missing" }, { timeout: CHUNK_LOAD_TIMEOUT_MS }),
    ).toBeInTheDocument();
  },
  CHUNK_LOAD_TIMEOUT_MS,
);

it(
  "leaves the document up when the preview fails",
  async () => {
    expectConsole(/no preview/);
    const anchor = document.createElement("a");
    const fail = vi.spyOn(anchor, "getBoundingClientRect").mockImplementation(() => {
      throw new Error("no preview");
    });
    render(
      <>
        <p>The document</p>
        <WikilinkPreview {...defaultProps} anchor={anchor} />
      </>,
    );
    await waitFor(() => expect(fail).toHaveBeenCalled(), { timeout: CHUNK_LOAD_TIMEOUT_MS });
    expect(screen.getByText("The document")).toBeInTheDocument();
  },
  CHUNK_LOAD_TIMEOUT_MS,
);
