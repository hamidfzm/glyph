import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { PromptModal } from "@/components/modals/PromptModal";
import { usePrompt } from "@/hooks/usePrompt";
import type { DirEntry } from "@/lib/tabs";
import { type Deferred, deferred } from "@/test/deferred";
import { FileTree } from "./FileTree";

const entryAt = (path: string, isDirectory = false): DirEntry => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  isDirectory,
  modified: 0,
});

const defaultTreeProps = {
  root: "/root",
  expanded: new Set<string>(),
  onToggle: vi.fn(),
  onOpenInNewWindow: vi.fn(),
  onCreateNote: vi.fn(async () => null),
  onCreateFromView: vi.fn(async () => null),
  onCreateFolder: vi.fn(async () => null),
  onDuplicate: vi.fn(async () => null),
  onMove: vi.fn(),
  onMoveEntry: vi.fn(),
  onReveal: vi.fn(),
  onDelete: vi.fn(async () => true),
};

interface RenamingTreeProps {
  /** Renames ask first, as one that rewrites links does. */
  asks?: boolean;
  onOpenFile?: (path: string) => void;
  /** Runs between the listing taking the new name and the rename resolving. */
  settle?: (path: string) => Promise<unknown>;
}

/** The tree over a listing that a rename replaces the row of, as the app's does. */
function RenamingTree({ asks = false, onOpenFile = vi.fn(), settle }: RenamingTreeProps) {
  const [entries, setEntries] = useState([entryAt("/root/ideas", true), entryAt("/root/post.md")]);
  const prompt = usePrompt<string, boolean>(false);

  const handleRename = async (path: string, name: string) => {
    await Promise.resolve();
    if (asks && !(await prompt.confirm(path))) return null;
    const newPath = path.endsWith(".md") ? `/root/${name}.md` : `/root/${name}`;
    setEntries((prev) =>
      prev.map((entry) => (entry.path === path ? entryAt(newPath, entry.isDirectory) : entry)),
    );
    await settle?.(path);
    return newPath;
  };

  return (
    <>
      <FileTree
        {...defaultTreeProps}
        nodes={new Map([["/root", entries]])}
        onOpenFile={onOpenFile}
        onRename={handleRename}
      />
      <button type="button">Elsewhere</button>
      <p>Document text</p>
      {prompt.request && (
        <PromptModal
          title="Update links"
          message="These files change:"
          onCancel={() => prompt.choose(false)}
          actions={
            <>
              <button type="button" onClick={() => prompt.choose(false)}>
                Cancel
              </button>
              <button type="button" data-autofocus onClick={() => prompt.choose(true)}>
                Update Links
              </button>
            </>
          }
        >
          <p>Index.md</p>
        </PromptModal>
      )}
    </>
  );
}

const row = (name: string) => screen.getByRole("button", { name });

async function startRename(user: UserEvent, name: string) {
  await user.pointer({ keys: "[MouseRight]", target: row(name) });
  await user.click(screen.getByText("Rename"));
  await user.clear(screen.getByRole("textbox"));
}

describe("FileTree focus across an inline rename", () => {
  it.each([
    ["Cancel", "post.md"],
    ["Update Links", "Trip.md"],
  ])("returns to the row when %s closes the prompt the rename opened", async (action, name) => {
    const user = userEvent.setup();
    render(<RenamingTree asks />);
    await startRename(user, "post.md");
    await user.keyboard("Trip{Enter}");

    await screen.findByRole("dialog");
    await user.click(screen.getByRole("button", { name: action }));

    await waitFor(() => expect(row(name)).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["post.md", "Trip", "Trip.md"],
    ["ideas", "Plans", "Plans"],
  ])("follows %s to the row of its new name when nothing asks", async (from, typed, to) => {
    const user = userEvent.setup();
    render(<RenamingTree />);
    await startRename(user, from);
    await user.keyboard(`${typed}{Enter}`);

    await waitFor(() => expect(row(to)).toHaveFocus());
  });

  it("returns to the row when Escape drops the edit", async () => {
    const user = userEvent.setup();
    render(<RenamingTree />);
    await startRename(user, "post.md");
    await user.keyboard("Trip{Escape}");

    expect(row("post.md")).toHaveFocus();
  });

  it("returns to the row when the name is left empty", async () => {
    const user = userEvent.setup();
    render(<RenamingTree />);
    await startRename(user, "post.md");
    await user.keyboard("{Enter}");

    expect(row("post.md")).toHaveFocus();
  });

  it("returns to the row after a click inside the input", async () => {
    const user = userEvent.setup();
    render(<RenamingTree />);
    await startRename(user, "post.md");
    await user.keyboard("Trip");
    await user.click(screen.getByRole("textbox"));
    await user.keyboard("{Enter}");

    await waitFor(() => expect(row("Trip.md")).toHaveFocus());
  });

  it("returns to the row when the window losing focus ends the edit", async () => {
    const user = userEvent.setup();
    render(<RenamingTree />);
    await startRename(user, "post.md");
    await user.keyboard("Trip");
    // The document keeps its active element while its window is inactive.
    fireEvent.blur(screen.getByRole("textbox"));

    await waitFor(() => expect(row("Trip.md")).toHaveFocus());
  });

  it("does not open the row while the Enter that ended the edit is held", async () => {
    const user = userEvent.setup();
    const onOpenFile = vi.fn();
    render(<RenamingTree onOpenFile={onOpenFile} />);
    await startRename(user, "post.md");
    await user.keyboard("Trip{Enter>3/}");

    await waitFor(() => expect(row("Trip.md")).toHaveFocus());
    expect(onOpenFile).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onOpenFile).toHaveBeenCalledWith("/root/Trip.md");
  });

  it("leaves focus where a click that ended the edit put it", async () => {
    const user = userEvent.setup();
    render(<RenamingTree />);
    await startRename(user, "post.md");
    await user.keyboard("Trip");
    await user.click(screen.getByRole("button", { name: "Elsewhere" }));

    await screen.findByRole("button", { name: "Trip.md" });
    expect(screen.getByRole("button", { name: "Elsewhere" })).toHaveFocus();
  });

  it("does not take focus back for a click on text, which leaves it nowhere", async () => {
    const user = userEvent.setup();
    render(<RenamingTree />);
    await startRename(user, "post.md");
    await user.keyboard("Trip");
    await user.click(screen.getByText("Document text"));

    await screen.findByRole("button", { name: "Trip.md" });
    await act(async () => {});
    expect(document.body).toHaveFocus();
  });

  it("does not take focus back for a click on the tree that focuses nothing", async () => {
    const user = userEvent.setup();
    render(<RenamingTree />);
    await startRename(user, "post.md");
    await user.keyboard("Trip");
    // A click on the tree's background, or on a row in WebKit, which focuses no button.
    await user.click(document.querySelector("[data-filetree-root]") as Element);

    await screen.findByRole("button", { name: "Trip.md" });
    await act(async () => {});
    expect(document.body).toHaveFocus();
  });

  it("does not take focus back from a Tab pressed while the rename ran", async () => {
    const user = userEvent.setup();
    const settled = deferred<void>();
    render(<RenamingTree settle={() => settled.promise} />);
    await startRename(user, "post.md");
    await user.keyboard("Trip{Enter}");
    await screen.findByRole("button", { name: "Trip.md" });
    await user.tab();
    const tabbed = document.activeElement;
    expect(tabbed).not.toBe(document.body);

    await act(async () => settled.resolve());
    expect(tabbed).toHaveFocus();
  });

  it("follows the row once a rename that takes a while settles", async () => {
    const user = userEvent.setup();
    const settled = deferred<void>();
    render(<RenamingTree settle={() => settled.promise} />);
    await startRename(user, "post.md");
    await user.keyboard("Trip{Enter}");
    await screen.findByRole("button", { name: "Trip.md" });

    await act(async () => settled.resolve());
    expect(row("Trip.md")).toHaveFocus();
  });

  it.each(["Elsewhere", "Document text"])(
    "does not take focus back from a click on %s made while the rename ran",
    async (text) => {
      const user = userEvent.setup();
      const settled = deferred<void>();
      render(<RenamingTree settle={() => settled.promise} />);
      await startRename(user, "post.md");
      await user.keyboard("Trip{Enter}");
      await screen.findByRole("button", { name: "Trip.md" });
      await user.click(screen.getByText(text));
      const clicked = document.activeElement;

      await act(async () => settled.resolve());
      expect(clicked).toHaveFocus();
    },
  );

  it("follows the edit that ended last when two renames overlap", async () => {
    const user = userEvent.setup();
    const settles = new Map<string, Deferred>();
    const settle = (path: string) => {
      const settled = deferred<void>();
      settles.set(path, settled);
      return settled.promise;
    };
    render(<RenamingTree settle={settle} />);
    await startRename(user, "post.md");
    await user.keyboard("Trip{Enter}");
    await screen.findByRole("button", { name: "Trip.md" });
    await startRename(user, "ideas");
    await user.keyboard("Plans{Enter}");
    await screen.findByRole("button", { name: "Plans" });

    await act(async () => settles.get("/root/post.md")?.resolve());
    await act(async () => settles.get("/root/ideas")?.resolve());
    expect(row("Plans")).toHaveFocus();
  });
});
