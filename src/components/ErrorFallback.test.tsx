import { platform } from "@tauri-apps/plugin-os";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ErrorFallback } from "./ErrorFallback";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: vi.fn(() => "macos") }));

const { show, setFocus, close } = vi.hoisted(() => ({
  show: vi.fn(() => Promise.resolve()),
  setFocus: vi.fn(() => Promise.resolve()),
  close: vi.fn(() => Promise.resolve()),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ show, setFocus, close, isMaximized: () => Promise.resolve(false) }),
}));

describe("ErrorFallback", () => {
  it("renders the recovery message", () => {
    const { container } = render(<ErrorFallback />);
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();
    // macOS draws the buttons, over a row that must still drag the window.
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector("[data-tauri-drag-region]")).not.toBeNull();
  });

  it("reveals the window so the message is not hidden on an early crash", async () => {
    render(<ErrorFallback />);
    await waitFor(() => expect(show).toHaveBeenCalled());
    await waitFor(() => expect(setFocus).toHaveBeenCalled());
  });

  it("keeps a title bar where the window has none of its own", async () => {
    vi.mocked(platform).mockReturnValue("windows");
    const { container } = render(<ErrorFallback />);
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    expect(close).toHaveBeenCalledOnce();
    expect(container.querySelector("[data-tauri-drag-region]")).not.toBeNull();
    // What sizes the buttons.
    expect(document.documentElement).toHaveAttribute("data-platform", "windows");
  });
});
