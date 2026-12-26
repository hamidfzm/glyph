import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { WikilinkPreview } from "./lazyWikilinkPreview";

it(
  "shows the preview once it has loaded",
  async () => {
    render(
      <WikilinkPreview
        anchor={document.createElement("a")}
        target="Missing"
        onOpen={vi.fn()}
        onKeepOpen={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(
      await screen.findByRole("dialog", { name: "Missing" }, { timeout: CHUNK_LOAD_TIMEOUT_MS }),
    ).toBeInTheDocument();
  },
  CHUNK_LOAD_TIMEOUT_MS,
);
