import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RelinkConfirmModal } from "./RelinkConfirmModal";

const defaultProps = {
  request: {
    root: "/p/ws",
    files: [
      { path: "/p/ws/Index.md", links: 1 },
      { path: "/p/ws/notes/Plan.md", links: 3 },
    ],
    stranded: [],
    unsaved: ["/p/ws/notes/Plan.md"],
  },
  onChoose: vi.fn(),
};

const UPDATED = "Links in these files will be updated to the new location:";
const BROKEN =
  "Some links in these files can't be updated. If you continue, they will no longer lead to their target:";
const stranded = [
  { path: "/p/ws/Index.md", links: 2 },
  { path: "/p/ws/Log.md", links: 1 },
];
const onlyStranded = { root: "/p/ws", files: [], stranded, unsaved: [] };

/** The rows of the list `message` introduces. */
const rowsOf = (message: string) =>
  within(screen.getByRole("list", { name: message }))
    .getAllByRole("listitem")
    .map((item) => item.textContent);

describe("RelinkConfirmModal", () => {
  it("lists every affected file under the workspace with its link count", () => {
    render(<RelinkConfirmModal {...defaultProps} />);
    expect(screen.getByText("Index.md")).toBeInTheDocument();
    expect(screen.getByText("notes/Plan.md")).toBeInTheDocument();
    expect(screen.getByText("1 link")).toBeInTheDocument();
    expect(screen.getByText("3 links")).toBeInTheDocument();
  });

  it("marks only the files whose unsaved changes are saved first", () => {
    render(<RelinkConfirmModal {...defaultProps} />);
    expect(screen.getAllByText("Unsaved changes will be saved first")).toHaveLength(1);
  });

  it.each([
    ["Update Links", true],
    ["Cancel", false],
  ])("reports %s as %s", (label, confirmed) => {
    const onChoose = vi.fn();
    render(<RelinkConfirmModal {...defaultProps} onChoose={onChoose} />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(onChoose).toHaveBeenCalledWith(confirmed);
  });

  it("names the prompt and describes it by the update alone when no link breaks", () => {
    render(<RelinkConfirmModal {...defaultProps} />);
    const dialog = screen.getByRole("dialog", { name: "Update links" });
    expect(dialog).toHaveAccessibleDescription(UPDATED);
    expect(rowsOf(UPDATED)).toEqual([
      "Index.md 1 link",
      "notes/Plan.md 3 links Unsaved changes will be saved first",
    ]);
    expect(screen.getAllByRole("list")).toHaveLength(1);
  });

  it("lists the files whose links break in a section of their own, ahead of the updated ones", () => {
    render(
      <RelinkConfirmModal {...defaultProps} request={{ ...defaultProps.request, stranded }} />,
    );
    const dialog = screen.getByRole("dialog", { name: "Some links will break" });
    expect(dialog).toHaveAccessibleDescription(`${BROKEN} ${UPDATED}`);
    expect(screen.getAllByRole("list").map((list) => list.getAttribute("aria-labelledby"))).toEqual(
      [BROKEN, UPDATED].map((message) => screen.getByText(message).id),
    );
    expect(rowsOf(BROKEN)).toEqual(["Index.md 2 links will break", "Log.md 1 link will break"]);
    expect(rowsOf(UPDATED)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Update Links" })).toBeInTheDocument();
  });

  it.each([
    ["Continue Anyway", true],
    ["Cancel", false],
  ])("offers no update when links only break, and reports %s as %s", (label, confirmed) => {
    const onChoose = vi.fn();
    render(<RelinkConfirmModal request={onlyStranded} onChoose={onChoose} />);
    const dialog = screen.getByRole("dialog", { name: "Some links will break" });
    expect(dialog).toHaveAccessibleDescription(BROKEN);
    expect(rowsOf(BROKEN)).toHaveLength(2);
    expect(screen.getAllByRole("list")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Update Links" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(onChoose).toHaveBeenCalledWith(confirmed);
  });

  it.each([
    ["links only break", onlyStranded],
    ["others are updated too", { ...defaultProps.request, stranded }],
  ])("focuses Cancel when %s", (_case, request) => {
    render(<RelinkConfirmModal {...defaultProps} request={request} />);
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("focuses Update Links", () => {
    render(<RelinkConfirmModal {...defaultProps} />);
    expect(screen.getByRole("button", { name: "Update Links" })).toHaveFocus();
  });

  it("cancels on Escape", () => {
    const onChoose = vi.fn();
    render(<RelinkConfirmModal {...defaultProps} onChoose={onChoose} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onChoose).toHaveBeenCalledWith(false);
  });
});
