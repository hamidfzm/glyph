import { invoke } from "@tauri-apps/api/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PluginsContext } from "@/contexts/PluginsContext";
import { createRegistry, type Registry } from "@/lib/plugins/registry";
import type { WorkspaceSettingsPanelEntry } from "@/lib/plugins/types";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import { renderInWorkspace } from "@/test/renderInWorkspace";
import { renderWithSync } from "@/test/renderWithSync";
import { WorkspaceSettingsModal, type WorkspaceSettingsTabId } from "./WorkspaceSettingsModal";

const defaultProps = {
  open: true,
  onClose: vi.fn(),
  tab: "website" as const,
  onTabChange: vi.fn(),
};

// The tab is controlled by the opener in production (useAppModals), so the
// tab-switch cases drive it through that same shape.
function Controlled({ initial = "website" }: { initial?: WorkspaceSettingsTabId }) {
  const [tab, setTab] = useState<WorkspaceSettingsTabId>(initial);
  return (
    <WorkspaceSettingsModal open tab={tab} onTabChange={setTab} onClose={defaultProps.onClose} />
  );
}

const notesPanel: WorkspaceSettingsPanelEntry = {
  pluginId: "com.x.notes",
  id: "settings",
  title: "Daily Notes",
  mount: (el) => {
    el.textContent = "notes panel";
  },
};

function pluginPanels() {
  return { panels: createRegistry<WorkspaceSettingsPanelEntry>() };
}

function renderWithPluginPanels(panels: Registry<WorkspaceSettingsPanelEntry>) {
  return renderInWorkspace(
    <PluginsContext.Provider value={pluginsContextValue({ workspaceSettingsPanels: panels })}>
      <Controlled />
    </PluginsContext.Provider>,
  );
}

// The Sync tab loads its config on mount; the Website tab reads site.json.
function mockSyncCommands() {
  vi.mocked(invoke).mockImplementation((cmd: string) => {
    switch (cmd) {
      case "sync_get_config":
        return Promise.resolve(null);
      case "sync_default_author":
        return Promise.resolve({ name: null, email: null });
      case "sync_repo_present":
        return Promise.resolve(true);
      case "sync_has_token":
        return Promise.resolve(false);
      case "read_file":
        return Promise.reject(new Error("not found"));
      default:
        return Promise.reject(new Error(`unexpected command ${cmd}`));
    }
  });
}

function mockConfigFile(content: string | null): Map<string, string> {
  const writes = new Map<string, string>();
  vi.mocked(invoke).mockImplementation((cmd: string, args?: unknown) => {
    const a = (args ?? {}) as Record<string, string>;
    switch (cmd) {
      case "read_file":
        return content === null ? Promise.reject(new Error("not found")) : Promise.resolve(content);
      case "create_dir_all":
        return Promise.resolve(undefined);
      case "write_file":
        writes.set(a.path, a.content);
        return Promise.resolve(undefined);
      default:
        return Promise.reject(new Error(`unexpected command ${cmd}`));
    }
  });
  return writes;
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  defaultProps.onClose = vi.fn();
});

describe("WorkspaceSettingsModal", () => {
  it("loads the existing config into the form", async () => {
    mockConfigFile(JSON.stringify({ title: "Field Notes", robots: "all", theme: "plain" }));
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />);
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: /site title/i })).toHaveValue("Field Notes"),
    );
    expect(screen.getByRole("combobox", { name: /search engines/i })).toHaveValue("all");
    expect(screen.getByRole("combobox", { name: /theme/i })).toHaveValue("plain");
  });

  it("saves only the fields the user set, creating .glyph/", async () => {
    const writes = mockConfigFile(null);
    const user = userEvent.setup();
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />, "/ws");

    await user.type(screen.getByRole("textbox", { name: /site title/i }), "My Notes");
    await user.selectOptions(screen.getByRole("combobox", { name: /search engines/i }), "all");
    await user.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => expect(writes.size).toBe(1));
    const saved = JSON.parse(writes.get("/ws/.glyph/site.json") ?? "{}");
    expect(saved).toEqual({ title: "My Notes", robots: "all" });
    expect(defaultProps.onClose).toHaveBeenCalled();
  });

  it("preserves keys it does not know and drops fields the user cleared", async () => {
    const writes = mockConfigFile(
      JSON.stringify({ title: "Old", robots: "all", futureKey: { nested: true } }),
    );
    const user = userEvent.setup();
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />, "/ws");
    const title = await screen.findByRole("textbox", { name: /site title/i });
    await waitFor(() => expect(title).toHaveValue("Old"));

    await user.clear(title);
    await user.selectOptions(screen.getByRole("combobox", { name: /search engines/i }), "");
    await user.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => expect(writes.size).toBe(1));
    const saved = JSON.parse(writes.get("/ws/.glyph/site.json") ?? "{}");
    // A config written by a newer Glyph survives a visit; cleared fields go.
    expect(saved).toEqual({ futureKey: { nested: true } });
  });

  it("surfaces the parser's message instead of writing an invalid config", async () => {
    const writes = mockConfigFile(null);
    const user = userEvent.setup();
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />);

    // socialImage without baseUrl is the parser's own rule.
    await user.type(screen.getByRole("textbox", { name: /social image/i }), "card.png");
    await user.click(screen.getByRole("button", { name: /save/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/"socialImage" requires "baseUrl"/);
    expect(writes.size).toBe(0);
    expect(defaultProps.onClose).not.toHaveBeenCalled();
  });

  it("offers the builtin themes in the picker", async () => {
    mockConfigFile(null);
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />);
    const picker = await screen.findByRole("combobox", { name: /theme/i });
    const options = Array.from(picker.querySelectorAll("option")).map((o) => o.textContent);
    expect(options).toEqual(["GitHub", "Plain"]);
    expect(picker).toHaveValue("github");
  });

  it("saves every form field the user filled in", async () => {
    const writes = mockConfigFile(null);
    const user = userEvent.setup();
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />, "/ws");

    await user.type(screen.getByRole("textbox", { name: /description/i }), "My notes");
    await user.type(screen.getByRole("textbox", { name: /^base url/i }), "https://example.com");
    await user.type(screen.getByRole("textbox", { name: /favicon/i }), "assets/logo.png");
    await user.type(screen.getByRole("textbox", { name: /social image/i }), "assets/card.png");
    await user.selectOptions(screen.getByRole("combobox", { name: /theme/i }), "plain");
    await user.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => expect(writes.size).toBe(1));
    expect(JSON.parse(writes.get("/ws/.glyph/site.json") ?? "{}")).toEqual({
      description: "My notes",
      baseUrl: "https://example.com",
      favicon: "assets/logo.png",
      socialImage: "assets/card.png",
      theme: "plain",
    });
  });

  it("surfaces a write failure instead of closing", async () => {
    mockConfigFile(null);
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      cmd === "read_file" || cmd === "write_file"
        ? Promise.reject(new Error("disk full"))
        : Promise.resolve(undefined),
    );
    const user = userEvent.setup();
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />);

    await user.type(screen.getByRole("textbox", { name: /site title/i }), "Notes");
    await user.click(screen.getByRole("button", { name: /save/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/disk full/);
    expect(defaultProps.onClose).not.toHaveBeenCalled();
  });

  it("stringifies a non-Error write failure for the alert", async () => {
    mockConfigFile(null);
    // Tauri command rejections are plain strings, not Error instances.
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      cmd === "read_file" || cmd === "write_file"
        ? Promise.reject("permission denied")
        : Promise.resolve(undefined),
    );
    const user = userEvent.setup();
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />);

    await user.type(screen.getByRole("textbox", { name: /site title/i }), "Notes");
    await user.click(screen.getByRole("button", { name: /save/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/permission denied/);
  });

  it("skips its opening animation when a key opened it", async () => {
    mockConfigFile(null);
    fireEvent.pointerDown(document.body);
    const { unmount } = renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />);
    expect(screen.getByRole("dialog")).not.toHaveAttribute("data-instant");
    unmount();

    fireEvent.keyDown(document.body, { key: "Enter" });
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />);
    expect(screen.getByRole("dialog")).toHaveAttribute("data-instant");
    expect(await screen.findByRole("combobox", { name: /theme/i })).toBeInTheDocument();
  });

  it("keeps the active tab selected when its nav button is clicked", async () => {
    mockConfigFile(null);
    const user = userEvent.setup();
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />);
    const tab = screen.getByRole("button", { name: "Website" });
    await user.click(tab);
    expect(tab).toHaveAttribute("aria-current", "page");
    expect(await screen.findByRole("combobox", { name: /theme/i })).toBeInTheDocument();
  });

  it("opens directly on the Sync tab when asked", async () => {
    mockSyncCommands();
    renderWithSync(<Controlled initial="sync" />);

    expect(await screen.findByRole("button", { name: "Save config" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cloud Sync" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("switches from Website to the Sync tab", async () => {
    mockSyncCommands();
    const user = userEvent.setup();
    renderWithSync(<Controlled />);

    await user.click(screen.getByRole("button", { name: "Cloud Sync" }));
    expect(await screen.findByRole("button", { name: "Save config" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /site title/i })).not.toBeInTheDocument();
  });

  it("lists a plugin's tab after the built-in ones and mounts its panel when picked", async () => {
    mockConfigFile(null);
    const { panels } = pluginPanels();
    panels.register(notesPanel);
    const user = userEvent.setup();
    renderWithPluginPanels(panels);

    const labels = screen
      .getAllByRole("button")
      .map((button) => button.textContent)
      .filter((label) => ["Website", "Cloud Sync", "Daily Notes"].includes(label ?? ""));
    expect(labels).toEqual(["Website", "Cloud Sync", "Daily Notes"]);

    await user.click(screen.getByRole("button", { name: "Daily Notes" }));
    expect(screen.getByText("notes panel")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Daily Notes" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.queryByRole("textbox", { name: /site title/i })).not.toBeInTheDocument();
  });

  it("falls back to the first tab when the plugin behind the open one unloads", async () => {
    mockConfigFile(null);
    const { panels } = pluginPanels();
    const unload = panels.register(notesPanel);
    const user = userEvent.setup();
    renderWithPluginPanels(panels);
    await user.click(screen.getByRole("button", { name: "Daily Notes" }));

    act(() => unload());

    expect(screen.queryByText("notes panel")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Daily Notes" })).not.toBeInTheDocument();
    expect(await screen.findByRole("textbox", { name: /site title/i })).toBeInTheDocument();
  });

  it("renders nothing while closed", () => {
    mockConfigFile(null);
    const { container } = renderInWorkspace(
      <WorkspaceSettingsModal {...defaultProps} open={false} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("closes on Escape", async () => {
    mockConfigFile(null);
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} onClose={onClose} />);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on Escape pressed inside the dialog", async () => {
    mockConfigFile(null);
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} onClose={onClose} />);
    screen.getByRole("button", { name: "Website" }).focus();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("keeps what is typed while it is open out of the document behind it", async () => {
    const user = userEvent.setup();
    const app = (open: boolean) => (
      <>
        <textarea aria-label="Document" />
        {open && <WorkspaceSettingsModal {...defaultProps} />}
      </>
    );
    const { rerender } = render(app(false));
    const documentBox = screen.getByRole("textbox", { name: "Document" });
    documentBox.focus();
    rerender(app(true));
    expect(screen.getByRole("dialog")).toHaveFocus();
    await user.keyboard("leaked");
    expect(documentBox).toHaveValue("");
    rerender(app(false));
    expect(documentBox).toHaveFocus();
  });

  it("closes on backdrop click but not on clicks inside the dialog", async () => {
    mockConfigFile(null);
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} onClose={onClose} />);

    await user.click(screen.getByRole("heading", { name: /workspace settings/i }));
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ignores a config load that resolves after unmount", async () => {
    let resolveRead: (raw: string) => void = () => {};
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      cmd === "read_file"
        ? new Promise<string>((resolve) => {
            resolveRead = resolve;
          })
        : Promise.resolve(undefined),
    );
    const { unmount } = renderInWorkspace(<WorkspaceSettingsModal {...defaultProps} />);
    unmount();
    // Resolving the stale read must not update state on the unmounted form.
    expect(() => resolveRead(JSON.stringify({ title: "late" }))).not.toThrow();
    await Promise.resolve();
  });

  it("shows the empty state when no workspace is open", () => {
    mockConfigFile(null);
    render(<WorkspaceSettingsModal {...defaultProps} />);
    expect(screen.getByText(/open a folder workspace/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Website" })).not.toBeInTheDocument();
  });
});
