import { platform } from "@tauri-apps/plugin-os";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerBoardView } from "@/test/fixtures/boardView";
import { EmptyState } from "./EmptyState";

function renderEmptyState(overrides: Partial<ComponentProps<typeof EmptyState>> = {}) {
  const props: ComponentProps<typeof EmptyState> = {
    platform: "macos",
    onNewDocument: vi.fn(),
    onOpenFile: vi.fn(),
    onOpenFolder: vi.fn(),
    onNewWorkspace: vi.fn(),
    onNewNote: vi.fn(),
    onNewFromView: vi.fn(),
    ...overrides,
  };
  return { ...render(<EmptyState {...props} />), props };
}

afterEach(() => {
  vi.mocked(platform).mockReturnValue("macos");
});

describe("EmptyState", () => {
  it("renders the heading", () => {
    renderEmptyState();
    expect(screen.getByText("Open a Markdown file")).toBeInTheDocument();
  });

  it("shows ⌘+O shortcut on macOS", () => {
    renderEmptyState({ platform: "macos" });
    expect(screen.getByText("⌘+O")).toBeInTheDocument();
  });

  it("shows Ctrl+O shortcut on Windows", () => {
    renderEmptyState({ platform: "windows" });
    expect(screen.getByText("Ctrl+O")).toBeInTheDocument();
  });

  it("shows Ctrl+O shortcut on Linux", () => {
    renderEmptyState({ platform: "linux" });
    expect(screen.getByText("Ctrl+O")).toBeInTheDocument();
  });

  it("calls onNewDocument when New Document button is clicked", () => {
    const { props } = renderEmptyState();
    fireEvent.click(screen.getByText("New Document"));
    expect(props.onNewDocument).toHaveBeenCalledOnce();
  });

  it("calls onOpenFile when Open File button is clicked", () => {
    const { props } = renderEmptyState();
    fireEvent.click(screen.getByText("Open File"));
    expect(props.onOpenFile).toHaveBeenCalledOnce();
  });

  it("calls onOpenFolder when Open Folder button is clicked", () => {
    const { props } = renderEmptyState();
    fireEvent.click(screen.getByText("Open Folder"));
    expect(props.onOpenFolder).toHaveBeenCalledOnce();
  });

  it("calls onNewWorkspace when New Workspace button is clicked", () => {
    const { props } = renderEmptyState();
    fireEvent.click(screen.getByText("New Workspace"));
    expect(props.onNewWorkspace).toHaveBeenCalledOnce();
  });

  it("renders Open File button with type=button", () => {
    renderEmptyState();
    const button = screen.getByText("Open File");
    expect(button).toHaveAttribute("type", "button");
  });

  it("hides the folder button and shortcut hint on android", () => {
    vi.mocked(platform).mockReturnValue("android");
    renderEmptyState({ platform: "android" });
    expect(screen.getByText("Open File")).toBeInTheDocument();
    expect(screen.queryByText("Open Folder")).not.toBeInTheDocument();
    expect(screen.queryByText(/\+O/)).not.toBeInTheDocument();
  });

  it("still calls onOpenFile on mobile", () => {
    vi.mocked(platform).mockReturnValue("ios");
    const { props } = renderEmptyState({ platform: "ios" });
    fireEvent.click(screen.getByText("Open File"));
    expect(props.onOpenFile).toHaveBeenCalledOnce();
  });

  it("shows the folder-empty prompt with a New Note action when folderEmpty", () => {
    renderEmptyState({ folderEmpty: true });
    expect(screen.getByText("No file open in this folder")).toBeInTheDocument();
    expect(screen.getByText("Pick a file from the sidebar to start reading.")).toBeInTheDocument();
    expect(screen.queryByText("New Document")).not.toBeInTheDocument();
    expect(screen.queryByText("Open File")).not.toBeInTheDocument();
    expect(screen.queryByText("Open Folder")).not.toBeInTheDocument();
    expect(screen.getByText("New Note")).toBeInTheDocument();
  });

  it("offers a new document of each type a plugin's view can create", () => {
    const { props } = renderEmptyState({ folderEmpty: true });
    expect(screen.queryByText("New Board")).not.toBeInTheDocument();
    let remove = () => {};
    act(() => {
      remove = registerBoardView();
    });
    fireEvent.click(screen.getByText("New Board"));
    expect(props.onNewFromView).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "board" }),
    );
    act(() => remove());
    expect(screen.queryByText("New Board")).not.toBeInTheDocument();
  });

  it("calls onNewNote when the folder-empty New Note button is clicked", () => {
    const { props } = renderEmptyState({ folderEmpty: true });
    fireEvent.click(screen.getByText("New Note"));
    expect(props.onNewNote).toHaveBeenCalledOnce();
  });
});
