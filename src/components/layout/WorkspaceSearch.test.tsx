import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import type { WorkspaceSearchController } from "@/hooks/useWorkspaceSearch";
import { coverApp } from "@/lib/appCover";
import { DEFAULT_SEARCH_OPTIONS } from "@/lib/workspaceSearch";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { searchController, TWO_HITS } from "@/test/fixtures/workspaceSearch";
import { WorkspaceSearch } from "./WorkspaceSearch";

function renderSearch(
  overrides: Partial<WorkspaceSearchController> = {},
  layout: Parameters<typeof sidebarLayoutValue>[0] = {},
) {
  const search = searchController({ open: true, query: "needle", focusWanted: true, ...overrides });
  const onClose = vi.fn();
  render(
    <SidebarLayoutContext.Provider value={sidebarLayoutValue(layout)}>
      <WorkspaceSearch workspaceRoot="/ws" search={search} onClose={onClose} />
    </SidebarLayoutContext.Provider>,
  );
  return { search, onClose };
}

const rows = () => [...document.querySelectorAll<HTMLElement>(".workspace-search-row")];
const selected = () => rows().map((row) => row.dataset.selected === "true");
const [first, second] = TWO_HITS.files[0].matches;

describe("WorkspaceSearch", () => {
  it("is a search landmark, not a dialog", () => {
    renderSearch();
    // The query library does not know the element's landmark role yet.
    expect(document.querySelector("search")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("groups hits under their file, with its folder, its count and its full path", () => {
    renderSearch({ results: TWO_HITS });

    const heading = screen.getByRole("heading", { level: 4 });
    expect(heading).toHaveTextContent("daily.mdnotes2");
    expect(heading).toHaveAttribute("title", "/ws/notes/daily.md");
    // Or 2026-12-16.md reads as md.2026-12-16 in a right-to-left language.
    expect(screen.getByText("daily.md")).toHaveAttribute("dir", "auto");
    expect(screen.getByText("notes")).toHaveAttribute("dir", "auto");
    const marks = document.querySelectorAll("mark.workspace-search-mark");
    expect([...marks].map((mark) => mark.textContent)).toEqual(["needle", "needle"]);
  });

  it("takes the focus when asked and says it did", () => {
    const { search } = renderSearch();
    expect(screen.getByRole("textbox")).toHaveFocus();
    expect(search.onFocused).toHaveBeenCalledOnce();
  });

  it("leaves the focus alone when it only comes back with the sidebar", () => {
    renderSearch({ focusWanted: false });
    expect(screen.getByRole("textbox")).not.toHaveFocus();
  });

  it("opens a clicked hit, stays open and hands the focus back to the field", async () => {
    const { search, onClose } = renderSearch({ results: TWO_HITS });
    await userEvent.click(rows()[1]);

    expect(search.openMatch).toHaveBeenCalledWith("/ws/notes/daily.md", second);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveFocus();
  });

  it("closes the phone's drawer on opening a hit", async () => {
    const closeCompactPanels = vi.fn();
    const { search } = renderSearch({ results: TWO_HITS }, { compact: true, closeCompactPanels });
    await userEvent.click(rows()[0]);

    expect(search.openMatch).toHaveBeenCalledWith("/ws/notes/daily.md", first);
    expect(closeCompactPanels).toHaveBeenCalledOnce();
  });

  it("steps hits with the arrow keys, clamped at both ends, and opens one on Enter", async () => {
    const { search } = renderSearch({ results: TWO_HITS });
    expect(selected()).toEqual([true, false]);

    await userEvent.keyboard("{ArrowUp}");
    expect(selected()).toEqual([true, false]);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(selected()).toEqual([false, true]);

    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", repeat: true });
    expect(search.openMatch).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(search.openMatch).toHaveBeenCalledWith("/ws/notes/daily.md", second);
  });

  it.each([
    ["with no hits", {}],
    ["while a scan runs and the hits are the last query's", { results: TWO_HITS, searching: true }],
  ])("ignores Enter %s", async (_case, overrides) => {
    const { search } = renderSearch(overrides);
    await userEvent.keyboard("{Enter}");
    expect(search.openMatch).not.toHaveBeenCalled();
  });

  it.each([
    ["Match case", "caseSensitive"],
    ["Match whole word", "wholeWord"],
    ["Use regular expression", "regex"],
  ])("toggles %s with the mouse and with Enter, without opening a hit", async (name, option) => {
    const { search } = renderSearch({ results: TWO_HITS });
    const toggle = screen.getByRole("button", { name });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle).toHaveAttribute("data-tip", name);

    await userEvent.click(toggle);
    toggle.focus();
    await userEvent.keyboard("{Enter}");
    expect(vi.mocked(search.toggleOption).mock.calls).toEqual([[option], [option]]);
    expect(search.openMatch).not.toHaveBeenCalled();
  });

  it("marks an active option as pressed", () => {
    renderSearch({ options: { ...DEFAULT_SEARCH_OPTIONS, caseSensitive: true } });
    expect(screen.getByRole("button", { name: "Match case" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it.each<[string, Partial<WorkspaceSearchController>, string]>([
    ["an empty query", { query: "" }, "Type to search every note in this workspace."],
    ["a scan under way", { searching: true }, "Searching..."],
    ["no hits", {}, "No matches"],
    ["a failed scan", { failed: true }, "Search failed."],
    [
      "a bad pattern",
      { failed: true, options: { ...DEFAULT_SEARCH_OPTIONS, regex: true } },
      "That regular expression is not valid.",
    ],
    [
      "oversized files",
      { results: { ...TWO_HITS, oversized: 2 } },
      "2 files were too large to search.",
    ],
  ])("says so for %s", (_case, overrides, message) => {
    renderSearch(overrides);
    expect(screen.getByText(message)).toBeInTheDocument();
  });

  it("says when the results were capped", () => {
    renderSearch({ results: { ...TWO_HITS, truncated: true } });
    expect(screen.getByText(/Narrow the search/)).toBeInTheDocument();
  });

  // At the end of the list it would be hundreds of rows out of sight.
  it("keeps the notes about a list in the bar that stays put", () => {
    renderSearch({ results: { ...TWO_HITS, truncated: true, oversized: 2 } });
    for (const note of [/Narrow the search/, /too large to search/]) {
      expect(screen.getByText(note).closest(".workspace-search-bar")).not.toBeNull();
    }
  });

  it("scrolls the selected row clear of the bar, however tall its notes make it", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(137);
    const heights: string[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      const view = this.closest<HTMLElement>(".workspace-search");
      heights.push(view?.style.getPropertyValue("--search-bar-height") ?? "");
    });
    renderSearch({ results: TWO_HITS });
    await userEvent.keyboard("{ArrowDown}");
    vi.restoreAllMocks();
    expect(heights).toEqual(["137px", "137px"]);
  });

  it("forwards typed input to the query", async () => {
    const { search } = renderSearch();
    await userEvent.type(screen.getByRole("textbox"), "x");
    expect(search.setQuery).toHaveBeenCalledWith("needlex");
  });

  it("closes on Escape from the field and from a hit, and by its button", async () => {
    const { onClose } = renderSearch({ results: TWO_HITS });
    await userEvent.keyboard("{Escape}");
    rows()[0].focus();
    await userEvent.keyboard("{Escape}");
    const close = screen.getByRole("button", { name: "Close search" });
    expect(close).toHaveAttribute("data-tip", "Close search");
    await userEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  describe("under a dialog", () => {
    const openDialog = () => {
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      document.body.append(dialog);
      return dialog;
    };

    it("leaves the focus and every key to one that covers the app", async () => {
      const uncover = coverApp("above");
      const { search, onClose } = renderSearch({ results: TWO_HITS });
      const field = screen.getByRole("textbox");
      expect(field).not.toHaveFocus();
      expect(search.onFocused).toHaveBeenCalled();
      field.focus();
      await userEvent.keyboard("{ArrowDown}{Enter}{Escape}");
      uncover();
      expect(selected()).toEqual([true, false]);
      expect(search.openMatch).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("leaves only Escape to a link preview", async () => {
      const { search, onClose } = renderSearch({ results: TWO_HITS });
      const preview = openDialog();
      await userEvent.keyboard("{ArrowDown}{Enter}{Escape}");
      preview.remove();
      expect(search.openMatch).toHaveBeenCalledWith("/ws/notes/daily.md", second);
      expect(onClose).not.toHaveBeenCalled();
    });

    it("does not close on the rest of the press that closed one", () => {
      const { onClose } = renderSearch();
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape", repeat: true });
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
      expect(onClose).toHaveBeenCalledOnce();
    });
  });
});
