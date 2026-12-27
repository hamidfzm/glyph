import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { RelinkConfirmModal } from "./lazyRelinkConfirm";

// The modal has its own suite; this one only checks that the chunk resolves.
vi.mock("./RelinkConfirmModal", () => ({
  RelinkConfirmModal: () => <div data-testid="relink-confirm-modal" />,
}));

const request = { root: "/p/ws", files: [], stranded: [], unsaved: [] };

describe("lazyRelinkConfirm", { timeout: CHUNK_LOAD_TIMEOUT_MS }, () => {
  it("lazily renders the RelinkConfirmModal", async () => {
    render(<RelinkConfirmModal request={request} onChoose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("relink-confirm-modal")).toBeInTheDocument(), {
      timeout: CHUNK_LOAD_TIMEOUT_MS,
    });
  });
});
