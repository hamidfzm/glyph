import { invoke } from "@tauri-apps/api/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabsContext, type TabsContextValue } from "@/contexts/TabsContext";
import type { Command } from "@/lib/commands";
import { restoreMatchMedia, stubMatchMedia } from "@/test/matchMedia";
import { restoreRaf, stubRaf } from "@/test/raf";
import { CommandPalette } from "./CommandPalette";
import { PromptModal } from "./PromptModal";

function cmd(over: Partial<Command>): Command {
  return {
    id: over.id ?? over.title ?? "x",
    title: over.title ?? "Untitled",
    section: over.section ?? "Commands",
    run: over.run ?? vi.fn(),
    ...over,
  };
}

function renderPalette(props: {
  open?: boolean;
  query?: string;
  commands?: Command[];
  onQueryChange?: (q: string) => void;
  onClose?: () => void;
}) {
  const merged = {
    open: props.open ?? true,
    query: props.query ?? "",
    commands: props.commands ?? [],
    onQueryChange: props.onQueryChange ?? vi.fn(),
    onClose: props.onClose ?? vi.fn(),
  };
  return { ...render(<CommandPalette {...merged} />), ...merged };
}

describe("CommandPalette", () => {
  it("renders nothing when closed", () => {
    const { container } = renderPalette({ open: false });
    expect(container.firstChild).toBeNull();
  });

  it("shows section headers for matching sections only", () => {
    renderPalette({
      commands: [
        cmd({ id: "note1", title: "First Note", section: "Files" }),
        cmd({ id: "open", title: "Open File", section: "Commands" }),
      ],
    });
    expect(screen.getByText("Files")).toBeInTheDocument();
    expect(screen.getByText("Commands")).toBeInTheDocument();
    // A file's name keeps its own direction in a right-to-left language.
    expect(screen.getByText("First Note")).toHaveAttribute("dir", "auto");
    expect(screen.queryByText("Headings")).not.toBeInTheDocument();
  });

  it("filters by query and shows empty state when nothing matches", () => {
    renderPalette({
      query: "xyz",
      commands: [cmd({ title: "Open File" })],
    });
    expect(screen.getByText("No results")).toBeInTheDocument();
  });

  it("invokes the top match on Enter and closes the palette", () => {
    const onClose = vi.fn();
    const run = vi.fn();
    renderPalette({
      query: "open",
      commands: [cmd({ id: "open", title: "Open File", run })],
      onClose,
    });
    const input = screen.getByLabelText("Command palette query");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(run).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("moves selection with ArrowDown / ArrowUp and runs the highlighted item", () => {
    const a = vi.fn();
    const b = vi.fn();
    renderPalette({
      commands: [
        cmd({ id: "a", title: "Alpha", section: "Commands", run: a }),
        cmd({ id: "b", title: "Beta", section: "Commands", run: b }),
      ],
    });
    const input = screen.getByLabelText("Command palette query");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(b).toHaveBeenCalledOnce();
    expect(a).not.toHaveBeenCalled();
  });

  it("ArrowUp at the top stays at index 0", () => {
    const a = vi.fn();
    const b = vi.fn();
    renderPalette({
      commands: [cmd({ id: "a", title: "Alpha", run: a }), cmd({ id: "b", title: "Beta", run: b })],
    });
    const input = screen.getByLabelText("Command palette query");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(a).toHaveBeenCalledOnce();
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    renderPalette({ onClose });
    fireEvent.keyDown(screen.getByLabelText("Command palette query"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("forwards query changes via onQueryChange", () => {
    const onQueryChange = vi.fn();
    renderPalette({ onQueryChange });
    fireEvent.change(screen.getByLabelText("Command palette query"), {
      target: { value: "file" },
    });
    expect(onQueryChange).toHaveBeenCalledWith("file");
  });

  it("clicking outside the inner palette closes it", () => {
    const onClose = vi.fn();
    const { container } = renderPalette({ onClose });
    fireEvent.click(container.querySelector(".command-palette-overlay") as Element);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("clicking an item runs it and closes", () => {
    const run = vi.fn();
    const onClose = vi.fn();
    renderPalette({
      commands: [cmd({ id: "x", title: "Run X", run })],
      onClose,
    });
    fireEvent.click(screen.getByText("Run X"));
    expect(run).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("highlights matched characters with <mark>", () => {
    const { container } = renderPalette({
      query: "op",
      commands: [cmd({ title: "Open Folder" })],
    });
    expect(container.querySelectorAll("mark").length).toBeGreaterThan(0);
  });

  it("clicking inside the inner palette does not close it", () => {
    const onClose = vi.fn();
    const { container } = renderPalette({
      onClose,
      commands: [cmd({ title: "Anything" })],
    });
    fireEvent.click(container.querySelector(".command-palette") as Element);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("hovering an item moves selection to it", () => {
    const a = vi.fn();
    const b = vi.fn();
    renderPalette({
      commands: [cmd({ id: "a", title: "Alpha", run: a }), cmd({ id: "b", title: "Beta", run: b })],
    });
    fireEvent.mouseEnter(screen.getByText("Beta"));
    fireEvent.keyDown(screen.getByLabelText("Command palette query"), { key: "Enter" });
    expect(b).toHaveBeenCalledOnce();
    expect(a).not.toHaveBeenCalled();
  });

  it("Escape fired directly on the overlay also closes", () => {
    const onClose = vi.fn();
    const { container } = renderPalette({ onClose });
    const overlay = container.querySelector(".command-palette-overlay") as Element;
    fireEvent.keyDown(overlay, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("non-Escape keys on the overlay are ignored", () => {
    const onClose = vi.fn();
    const { container } = renderPalette({ onClose });
    const overlay = container.querySelector(".command-palette-overlay") as Element;
    fireEvent.keyDown(overlay, { key: "a" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Enter with no matches is a no-op", () => {
    const onClose = vi.fn();
    renderPalette({
      query: "zzz",
      commands: [cmd({ title: "Open File" })],
      onClose,
    });
    fireEvent.keyDown(screen.getByLabelText("Command palette query"), { key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("other keys in the input are ignored by the palette handler", () => {
    const onClose = vi.fn();
    renderPalette({ onClose });
    fireEvent.keyDown(screen.getByLabelText("Command palette query"), { key: "a" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ArrowDown does not go past the last item", () => {
    const a = vi.fn();
    const b = vi.fn();
    renderPalette({
      commands: [cmd({ id: "a", title: "Alpha", run: a }), cmd({ id: "b", title: "Beta", run: b })],
    });
    const input = screen.getByLabelText("Command palette query");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(b).toHaveBeenCalledOnce();
    expect(a).not.toHaveBeenCalled();
  });

  it("draws the shortcut as this platform's keys", () => {
    const { container } = renderPalette({
      commands: [cmd({ title: "Open Folder", shortcut: "Cmd/Ctrl+Shift+O" })],
    });
    const keys = [...container.querySelectorAll("kbd")].map((key) => key.textContent);
    expect(keys).toEqual(["⌘", "⇧", "O"]);
  });

  it("draws a hint it cannot read as one key", () => {
    const { container } = renderPalette({
      commands: [cmd({ title: "Jump", shortcut: "g then g" })],
    });
    expect(container.querySelector("kbd")).toHaveTextContent("g then g");
  });

  it("renders the subtitle when provided", () => {
    renderPalette({
      commands: [cmd({ title: "note.md", subtitle: "/workspace/note.md", section: "Files" })],
    });
    expect(screen.getByText("/workspace/note.md")).toBeInTheDocument();
  });

  it("renders the leading icon when provided, and an empty slot when not", () => {
    const { container } = renderPalette({
      commands: [
        cmd({ id: "with", title: "With Icon", icon: () => <svg aria-label="icon" role="img" /> }),
        cmd({ id: "without", title: "Without Icon" }),
      ],
    });
    expect(screen.getByRole("img", { name: "icon" })).toBeInTheDocument();
    // Both rows keep the slot, so titles stay aligned when only some have icons.
    expect(container.querySelectorAll(".command-palette-icon")).toHaveLength(2);
    expect(screen.getByText("Without Icon")).toBeInTheDocument();
  });

  it("draws a plugin command's icon from its markup, without parsing it into the page", () => {
    const { container } = renderPalette({
      commands: [cmd({ id: "plugin", title: "Open Graph", iconSvg: "<svg><script/></svg>" })],
    });
    const slot = container.querySelector(".command-palette-icon");
    expect(slot?.querySelector("[data-plugin-icon]")).not.toBeNull();
    expect(slot?.querySelector("svg, script")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });

  it("focuses the input when opened", () => {
    renderPalette({});
    expect(document.activeElement).toBe(screen.getByLabelText("Command palette query"));
  });

  it.each(["{Tab}", "{Shift>}{Tab}{/Shift}"])(
    "keeps the query focused on %s, so Escape still closes it",
    async (keys) => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      renderPalette({ onClose, commands: [cmd({ title: "Open File" })] });
      await user.keyboard(keys);
      expect(screen.getByLabelText("Command palette query")).toHaveFocus();
      await user.keyboard("{Escape}");
      expect(onClose).toHaveBeenCalledOnce();
    },
  );

  it("keeps the query focused when its frame is pressed", async () => {
    const user = userEvent.setup();
    const onQueryChange = vi.fn();
    renderPalette({ onQueryChange, commands: [cmd({ title: "Open File" })] });
    await user.click(screen.getByText("Commands"));
    await user.keyboard("a");
    expect(onQueryChange).toHaveBeenCalledWith("a");
  });

  it("still takes the caret where the query is pressed", () => {
    renderPalette({});
    expect(fireEvent.mouseDown(screen.getByLabelText("Command palette query"))).toBe(true);
  });

  it("hands focus back before a dialog its command opened takes it", () => {
    const outside = document.body.appendChild(document.createElement("button"));
    outside.focus();
    const props = { query: "", commands: [], onQueryChange: vi.fn(), onClose: vi.fn() };
    const app = (step: "palette" | "prompt" | "document") => (
      <>
        <CommandPalette {...props} open={step === "palette"} />
        {step === "prompt" && (
          <PromptModal
            title="Prompt"
            onCancel={vi.fn()}
            actions={
              <button type="button" data-autofocus>
                OK
              </button>
            }
          >
            text
          </PromptModal>
        )}
      </>
    );
    const { rerender } = render(app("palette"));
    rerender(app("prompt"));
    expect(screen.getByRole("button", { name: "OK" })).toHaveFocus();
    rerender(app("document"));
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it("hands focus back when it closes", () => {
    const outside = document.body.appendChild(document.createElement("button"));
    outside.focus();
    const props = { query: "", commands: [], onQueryChange: vi.fn(), onClose: vi.fn() };
    const { rerender } = render(<CommandPalette {...props} open />);
    expect(outside).not.toHaveFocus();
    rerender(<CommandPalette {...props} open={false} />);
    expect(outside).toHaveFocus();
    outside.remove();
  });

  describe("spring presence", () => {
    // Opened with the pointer: what a key opens does not animate.
    beforeEach(() => {
      fireEvent.pointerDown(document.body);
    });
    afterEach(() => {
      restoreRaf();
      restoreMatchMedia();
    });

    const paletteProps = {
      query: "",
      commands: [],
      onQueryChange: vi.fn(),
      onClose: vi.fn(),
    };

    it("stays mounted while the close spring runs, then unmounts", () => {
      const raf = stubRaf();
      const { container, rerender } = render(<CommandPalette {...paletteProps} open />);
      act(() => raf.settle());

      rerender(<CommandPalette {...paletteProps} open={false} />);
      const overlay = container.querySelector(".command-palette-overlay");
      expect(overlay).toBeInTheDocument();
      // Ghost input is inert while closing.
      expect(overlay?.hasAttribute("inert")).toBe(true);

      act(() => raf.settle());
      expect(container.querySelector(".command-palette-overlay")).not.toBeInTheDocument();
    });

    it("reopening mid-close keeps the same node and reverses", () => {
      const raf = stubRaf();
      const { container, rerender } = render(<CommandPalette {...paletteProps} open />);
      act(() => raf.settle());

      rerender(<CommandPalette {...paletteProps} open={false} />);
      act(() => raf.frame());
      const overlay = container.querySelector(".command-palette-overlay") as HTMLElement;

      const input = screen.getByLabelText("Command palette query");
      // A browser blurs an inert element and refuses it focus; happy-dom does neither.
      input.blur();
      const inertOnFocus: boolean[] = [];
      input.addEventListener("focus", () => inertOnFocus.push(overlay.hasAttribute("inert")));
      rerender(<CommandPalette {...paletteProps} open />);
      expect(input).toHaveFocus();
      expect(inertOnFocus).toEqual([false]);
      expect(container.querySelector(".command-palette-overlay")).toBe(overlay);
      expect(overlay.hasAttribute("inert")).toBe(false);
      act(() => raf.settle());
      expect(overlay.style.getPropertyValue("--presence")).toBe("1");
    });

    it("does not run commands from a closing palette", () => {
      const raf = stubRaf();
      const run = vi.fn();
      const onClose = vi.fn();
      const props = {
        ...paletteProps,
        commands: [cmd({ id: "x", title: "Xx", run })],
        onClose,
      };
      const { rerender } = render(<CommandPalette {...props} open />);
      act(() => raf.settle());

      rerender(<CommandPalette {...props} open={false} />);
      const input = screen.getByLabelText("Command palette query");
      fireEvent.keyDown(input, { key: "Enter" });
      fireEvent.click(screen.getByText("Xx"));
      expect(run).not.toHaveBeenCalled();
      fireEvent.keyDown(input, { key: "Escape" });
      expect(onClose).not.toHaveBeenCalled();
    });

    it("closes instantly under reduced motion", () => {
      stubRaf();
      stubMatchMedia(true);
      const { container, rerender } = render(<CommandPalette {...paletteProps} open />);
      rerender(<CommandPalette {...paletteProps} open={false} />);
      expect(container.querySelector(".command-palette-overlay")).not.toBeInTheDocument();
    });
  });

  it("narrows Files rows to the paths a tag query selected", async () => {
    // The palette sends the raw query to the index and ranks what comes back.
    vi.mocked(invoke).mockResolvedValue({
      filters: [{ field: "tag", value: "work" }],
      text: "",
      paths: ["/ws/spec.md"],
    });
    const workspace = { root: "/ws", expanded: new Set<string>(), nodes: new Map() };
    render(
      <TabsContext.Provider value={{ workspace } as unknown as TabsContextValue}>
        <CommandPalette
          open
          query="tag:work"
          commands={[
            cmd({ id: "spec", title: "spec.md", section: "Files", path: "/ws/spec.md" }),
            cmd({ id: "diary", title: "diary.md", section: "Files", path: "/ws/diary.md" }),
            cmd({ id: "settings", title: "Settings" }),
          ]}
          onQueryChange={vi.fn()}
          onClose={vi.fn()}
        />
      </TabsContext.Provider>,
    );

    await waitFor(() => expect(screen.queryByText("diary.md")).not.toBeInTheDocument());
    expect(screen.getByText("spec.md")).toBeInTheDocument();
    expect(screen.queryByText("Settings")).not.toBeInTheDocument();
  });
});
