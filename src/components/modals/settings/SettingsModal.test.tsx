import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { SettingsModal, type SettingsTabId } from "./SettingsModal";

// The Privacy tab's Secrets section asks the backend which keychain slots are
// filled; nothing is stored in these tests.
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn().mockResolvedValue(false) }));
// The Plugins tab has its own suite; here it only needs to mount.
vi.mock("@/components/plugins/PluginsTab", () => ({ PluginsTab: () => <div>plugins tab</div> }));
vi.mock("./SettingsSyncTab", () => ({ SettingsSyncTab: () => <div>sync tab</div> }));
const mobile = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/platform")>()),
  isMobilePlatform: () => mobile.value,
}));

// The tab is controlled by the opener in production (useAppModals), so the
// tab-switch cases drive it through that same shape.
function Controlled({
  onClose,
  initial = "appearance",
}: {
  onClose: () => void;
  initial?: SettingsTabId;
}) {
  const [tab, setTab] = useState<SettingsTabId>(initial);
  return <SettingsModal open tab={tab} onTabChange={setTab} onClose={onClose} />;
}

/** The button that opens a section; its name is also the open pane's title. */
const section = (name: string) =>
  within(screen.getByRole("navigation")).getByRole("button", { name });

function withSettings(overrides: Partial<SettingsContextValue> = {}) {
  const value: SettingsContextValue = {
    settings: DEFAULT_SETTINGS,
    updateSettings: vi.fn(),
    resetSettings: vi.fn(),
    flushSettings: async () => true,
    loaded: true,
    ...overrides,
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
  );
  return { value, wrapper };
}

describe("SettingsModal", () => {
  it("renders nothing when closed", () => {
    const { wrapper } = withSettings();
    const { container } = render(
      <SettingsModal open={false} onClose={vi.fn()} tab="appearance" onTabChange={vi.fn()} />,
      {
        wrapper,
      },
    );
    expect(container.querySelector(".settings-overlay")).toBeNull();
  });

  it("renders the modal with all top-level tabs when open", () => {
    const { wrapper } = withSettings();
    render(<Controlled onClose={vi.fn()} />, { wrapper });

    const names = within(screen.getByRole("navigation", { name: "Settings" }))
      .getAllByRole("button")
      .map((button) => button.textContent);
    expect(names).toEqual([
      "Appearance",
      "Layout",
      "Behavior",
      "Hotkeys",
      "Markdown",
      "Editor",
      "Print",
      "AI",
      "Plugins",
      "Privacy",
      "Sync",
    ]);
  });

  it("titles the pane after the current section and marks it for assistive tech", () => {
    const { wrapper } = withSettings();
    render(<Controlled onClose={vi.fn()} />, { wrapper });
    expect(screen.getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
    expect(section("Appearance")).toHaveAttribute("aria-current", "page");

    fireEvent.click(section("Layout"));
    expect(screen.getByRole("heading", { name: "Layout" })).toBeInTheDocument();
    expect(section("Layout")).toHaveAttribute("aria-current", "page");
    expect(section("Appearance")).not.toHaveAttribute("aria-current");
  });

  it("shows the settings repo on the Sync tab, without the Reset footer", () => {
    const { wrapper } = withSettings();
    render(<Controlled onClose={vi.fn()} />, { wrapper });
    expect(screen.getByRole("button", { name: "Reset to Defaults" })).toBeInTheDocument();
    fireEvent.click(section("Sync"));
    expect(screen.getByText("sync tab")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset to Defaults" })).not.toBeInTheDocument();
  });

  it("leaves out the Sync tab on mobile, where the git engine is not built", () => {
    mobile.value = true;
    const { wrapper } = withSettings();
    render(<Controlled onClose={vi.fn()} />, { wrapper });
    expect(screen.queryByText("Sync")).not.toBeInTheDocument();
    mobile.value = false;
  });

  it("opens on the tab the opener picked, so Manage Plugins lands on Plugins", () => {
    const { wrapper } = withSettings();
    render(<Controlled onClose={vi.fn()} initial="plugins" />, { wrapper });
    expect(screen.getByText("plugins tab")).toBeInTheDocument();

    fireEvent.click(section("Appearance"));
    expect(screen.queryByText("plugins tab")).not.toBeInTheDocument();
    fireEvent.click(section("Plugins"));
    expect(screen.getByText("plugins tab")).toBeInTheDocument();
    // Reset only touches app settings, so it is hidden under the plugin list.
    expect(screen.queryByText("Reset to Defaults")).not.toBeInTheDocument();
  });

  it("goes to the Plugins tab from the Appearance color scheme's Manage link", () => {
    const { wrapper } = withSettings();
    render(<Controlled onClose={vi.fn()} />, { wrapper });

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    expect(screen.getByText("plugins tab")).toBeInTheDocument();
  });

  it("renders each tab's content when selected", async () => {
    const { wrapper } = withSettings();
    render(<Controlled onClose={vi.fn()} />, { wrapper });

    fireEvent.click(section("Layout"));
    expect(screen.getByText("Sidebars")).toBeInTheDocument();

    fireEvent.click(section("Behavior"));
    expect(screen.getByText("Auto-reload")).toBeInTheDocument();

    fireEvent.click(section("Markdown"));
    expect(screen.getByText("Markdown Features")).toBeInTheDocument();

    fireEvent.click(section("Editor"));
    expect(screen.getByText("Keymap")).toBeInTheDocument();

    fireEvent.click(section("Hotkeys"));
    expect(screen.getByText("Open File")).toBeInTheDocument();

    fireEvent.click(section("AI"));
    expect(screen.getByText("AI Provider")).toBeInTheDocument();

    fireEvent.click(section("Print"));
    expect(screen.getByText("Print & PDF Export")).toBeInTheDocument();

    fireEvent.click(section("Privacy"));
    expect(screen.getByText("Error Reporting")).toBeInTheDocument();
    // Let the Secrets section's presence lookup settle before unmounting.
    expect(await screen.findAllByText("Not set")).toHaveLength(2);
  });

  it("calls onClose when Escape is pressed", () => {
    const onClose = vi.fn();
    const { wrapper } = withSettings();
    render(<Controlled onClose={onClose} />, { wrapper });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps what is typed while it is open out of the document behind it", async () => {
    const user = userEvent.setup();
    const { wrapper } = withSettings();
    const onUndo = vi.fn();
    document.addEventListener("keydown", onUndo);
    const app = (open: boolean) => (
      <>
        <textarea aria-label="Document" />
        {open && <Controlled onClose={vi.fn()} />}
      </>
    );
    const { rerender } = render(app(false), { wrapper });
    const documentBox = screen.getByRole("textbox", { name: "Document" });
    documentBox.focus();

    rerender(app(true));
    expect(section("Appearance")).toHaveFocus();
    await user.keyboard(" leaked{Control>}z{/Control}");
    for (let i = 0; i < 40; i++) await user.tab();
    await user.keyboard("leaked");
    expect(documentBox).toHaveValue("");
    expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement);
    expect(onUndo).not.toHaveBeenCalled();

    rerender(app(false));
    await user.keyboard("!");
    expect(documentBox).toHaveValue("!");
    document.removeEventListener("keydown", onUndo);
  });

  it.each<SettingsTabId>(["layout", "behavior", "markdown", "editor", "print", "privacy"])(
    "names every switch in the %s section",
    async (tab) => {
      const { wrapper } = withSettings();
      render(<Controlled onClose={vi.fn()} initial={tab} />, { wrapper });
      const switches = await screen.findAllByRole("checkbox");
      for (const control of switches) {
        const row = control.closest(".settings-row") as HTMLElement;
        const text = row.querySelector(".settings-label")?.textContent as string;
        expect(control).toHaveAccessibleName(text);
      }
    },
  );

  it("does not call onClose on other keys", () => {
    const onClose = vi.fn();
    const { wrapper } = withSettings();
    render(<Controlled onClose={onClose} />, { wrapper });

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("handles keydown on the dialog overlay (Escape closes, other keys do not)", () => {
    const onClose = vi.fn();
    const { wrapper } = withSettings();
    const { container } = render(<Controlled onClose={onClose} />, { wrapper });
    const overlay = container.querySelector(".settings-overlay") as Element;

    fireEvent.keyDown(overlay, { key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(overlay, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("calls onClose when the backdrop is clicked but not when content is clicked", () => {
    const onClose = vi.fn();
    const { wrapper } = withSettings();
    const { container } = render(<Controlled onClose={onClose} />, {
      wrapper,
    });

    const overlay = container.querySelector(".settings-overlay");
    fireEvent.click(overlay as Element);
    expect(onClose).toHaveBeenCalledTimes(1);

    onClose.mockClear();
    fireEvent.click(section("Appearance"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("invokes updateSettings when an Appearance segmented control changes", () => {
    const updateSettings = vi.fn();
    const { wrapper } = withSettings({ updateSettings });
    render(<Controlled onClose={vi.fn()} />, { wrapper });

    fireEvent.click(screen.getByText("Dark"));
    expect(updateSettings).toHaveBeenCalledWith("appearance.theme", "dark");
  });

  it("clears recent files via the Behavior tab", () => {
    const updateSettings = vi.fn();
    const { wrapper } = withSettings({
      updateSettings,
      settings: {
        ...DEFAULT_SETTINGS,
        behavior: { ...DEFAULT_SETTINGS.behavior, recentFiles: ["/p/a.md", "/p/b.md"] },
      },
    });
    render(<Controlled onClose={vi.fn()} />, { wrapper });

    fireEvent.click(section("Behavior"));
    fireEvent.click(screen.getByText(/Clear Recent Files/i));
    expect(updateSettings).toHaveBeenCalledWith("behavior.recentFiles", []);
  });

  it("toggles error reporting from the Privacy tab", async () => {
    const updateSettings = vi.fn();
    const { wrapper } = withSettings({ updateSettings });
    render(<Controlled onClose={vi.fn()} />, { wrapper });

    fireEvent.click(section("Privacy"));
    expect(screen.getByText("Send crash reports")).toBeInTheDocument();
    await screen.findAllByText("Not set");

    const toggle = screen.getByRole("checkbox");
    fireEvent.click(toggle);
    expect(updateSettings).toHaveBeenCalledWith("privacy.errorReporting", true);
  });

  it("shows the custom font input when the font family is custom", () => {
    const { wrapper } = withSettings({
      settings: {
        ...DEFAULT_SETTINGS,
        appearance: { ...DEFAULT_SETTINGS.appearance, fontFamily: "custom" },
      },
    });
    render(<Controlled onClose={vi.fn()} />, { wrapper });
    expect(screen.getByText("Custom Font Name")).toBeInTheDocument();
  });

  it("shows the API key field for cloud AI providers", () => {
    const { wrapper } = withSettings({
      settings: { ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai, provider: "claude" } },
    });
    render(<Controlled onClose={vi.fn()} />, { wrapper });
    fireEvent.click(section("AI"));
    expect(screen.getByText("API Key")).toBeInTheDocument();
    expect(screen.getByText("Model")).toBeInTheDocument();
  });

  it("shows the Ollama URL field for the local provider", () => {
    const { wrapper } = withSettings({
      settings: { ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai, provider: "ollama" } },
    });
    render(<Controlled onClose={vi.fn()} />, { wrapper });
    fireEvent.click(section("AI"));
    expect(screen.getByText("Ollama URL")).toBeInTheDocument();
  });

  it("calls resetSettings from the footer Reset button", () => {
    const resetSettings = vi.fn();
    const { wrapper } = withSettings({ resetSettings });
    render(<Controlled onClose={vi.fn()} />, { wrapper });

    fireEvent.click(screen.getByText("Reset to Defaults"));
    expect(resetSettings).toHaveBeenCalled();
  });
});
