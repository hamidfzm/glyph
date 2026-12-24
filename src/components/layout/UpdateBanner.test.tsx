import { openUrl } from "@tauri-apps/plugin-opener";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { UPDATE_CHANNELS } from "@/lib/updateChannels";
import { UpdateBanner } from "./UpdateBanner";

const UPDATE = {
  latestVersion: "0.9.0",
  currentVersion: "0.8.1",
  channel: UPDATE_CHANNELS.direct,
};

describe("UpdateBanner", () => {
  it("renders nothing when there is no update", () => {
    const { container } = render(<UpdateBanner update={null} onDismiss={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the available and current versions", () => {
    render(<UpdateBanner update={UPDATE} onDismiss={vi.fn()} />);
    expect(screen.getByText("Glyph 0.9.0")).toBeInTheDocument();
    expect(screen.getByText(/is available/)).toBeInTheDocument();
    expect(screen.getByText(/you have 0\.8\.1/)).toBeInTheDocument();
  });

  it("opens the release URL when Download is clicked", async () => {
    render(<UpdateBanner update={UPDATE} onDismiss={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(openUrl).toHaveBeenCalledWith("https://github.com/hamidfzm/glyph/releases/latest");
    expect(screen.queryByRole("button", { name: "Copy Update Command" })).not.toBeInTheDocument();
  });

  it("offers a package manager's own command and page instead of a download", async () => {
    const user = userEvent.setup();
    render(
      <UpdateBanner
        update={{ ...UPDATE, channel: UPDATE_CHANNELS.chocolatey }}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByText(/is available from Chocolatey/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Copy Update Command" }));
    expect(await navigator.clipboard.readText()).toBe("choco upgrade glyph");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open Package Page" }));
    expect(openUrl).toHaveBeenLastCalledWith("https://community.chocolatey.org/packages/glyph");
  });

  it("calls onDismiss when the close button is clicked", async () => {
    const onDismiss = vi.fn();
    render(<UpdateBanner update={UPDATE} onDismiss={onDismiss} />);
    await userEvent.click(screen.getByRole("button", { name: "Dismiss update notification" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
