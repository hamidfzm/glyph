import { platform } from "@tauri-apps/plugin-os";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { subscribe } from "@/lib/tauriEvent";
import { expectConsole } from "@/test/consoleGuard";
import { WindowControls } from "./WindowControls";

const win = vi.hoisted(() => ({
  close: vi.fn(() => Promise.resolve()),
  minimize: vi.fn(() => Promise.resolve()),
  toggleMaximize: vi.fn(() => Promise.resolve()),
  isMaximized: vi.fn(() => Promise.resolve(false)),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => win }));
vi.mock("@/lib/tauriEvent", () => ({ subscribe: vi.fn(() => () => {}) }));

const button = (name: string) => screen.getByRole("button", { name });

describe("WindowControls", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    win.isMaximized.mockResolvedValue(false);
  });

  afterEach(() => vi.mocked(platform).mockReturnValue("macos"));

  it("draws Windows' own glyphs there, and icons elsewhere", async () => {
    vi.mocked(platform).mockReturnValue("windows");
    const { unmount } = render(<WindowControls />);
    await act(async () => {});
    expect(button("Close")).toHaveTextContent("\uE8BB");
    unmount();

    vi.mocked(platform).mockReturnValue("linux");
    render(<WindowControls />);
    await act(async () => {});
    expect(button("Close").querySelector("svg")).not.toBeNull();
  });

  it("minimizes, maximizes, and asks the window to close", async () => {
    render(<WindowControls />);
    await act(async () => {});
    fireEvent.click(button("Minimize"));
    fireEvent.click(button("Maximize"));
    // `close`, not `destroy`: closing saves first.
    fireEvent.click(button("Close"));
    expect(win.minimize).toHaveBeenCalledOnce();
    expect(win.toggleMaximize).toHaveBeenCalledOnce();
    expect(win.close).toHaveBeenCalledOnce();
  });

  it("follows the window however it is maximized", async () => {
    render(<WindowControls />);
    await act(async () => {});
    const [event, handleResize] = vi.mocked(subscribe).mock.calls[0];
    expect(event).toBe("tauri://resize");

    win.isMaximized.mockResolvedValue(true);
    await act(async () => handleResize({ event, id: 0, payload: null }));
    expect(button("Restore")).toBeInTheDocument();
  });

  it("keeps the focus in the document when pressed", async () => {
    render(<WindowControls />);
    await act(async () => {});
    expect(fireEvent.mouseDown(button("Minimize"))).toBe(false);
  });

  it("logs a state it cannot read", async () => {
    expectConsole(/Failed to read the window's state/);
    const errorSpy = vi.spyOn(console, "error");
    win.isMaximized.mockRejectedValue("gone");
    render(<WindowControls />);
    await vi.waitFor(() => expect(errorSpy).toHaveBeenCalled());
  });
});
