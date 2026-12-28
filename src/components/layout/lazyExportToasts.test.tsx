import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { ExportToasts } from "./lazyExportToasts";

const idle = { exporting: null, siteProgress: null, notice: null, onDismissNotice: vi.fn() };

it(
  "loads the toasts once something is exported",
  async () => {
    const { container, rerender } = render(<ExportToasts {...idle} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ExportToasts {...idle} exporting="html" />);
    expect(
      await screen.findByRole("status", undefined, { timeout: CHUNK_LOAD_TIMEOUT_MS }),
    ).toBeInTheDocument();
  },
  CHUNK_LOAD_TIMEOUT_MS,
);
