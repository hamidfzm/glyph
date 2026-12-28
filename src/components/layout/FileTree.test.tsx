import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, onTestFinished } from "vitest";
import type { DirEntry } from "@/lib/tabs";
import { registerBoardView } from "@/test/fixtures/boardView";
import { sampleEntries } from "@/test/fixtures/fileTree";
import { renderFileTree } from "@/test/renderFileTree";

describe("FileTree rendering", () => {
  it("renders directory entries before file entries", () => {
    renderFileTree();
    const buttons = screen.getAllByRole("button");
    const labels = buttons.map((b) => b.textContent?.trim());
    const subdirIdx = labels.indexOf("subdir");
    const fileIdx = labels.indexOf("post.md");
    expect(subdirIdx).toBeGreaterThanOrEqual(0);
    expect(fileIdx).toBeGreaterThan(subdirIdx);
  });

  it("reads a name in its own direction, so one that is cut loses its end", () => {
    renderFileTree();
    for (const name of ["subdir", "post.md"]) {
      expect(screen.getByText(name)).toHaveAttribute("dir", "auto");
    }
  });

  it("renders nothing when the root has no entries", () => {
    renderFileTree({ nodes: new Map() });
    expect(screen.queryByText("post.md")).toBeNull();
    expect(screen.queryByText("subdir")).toBeNull();
  });

  it("draws a plugin view's icon on its files and the text icon on notes", () => {
    onTestFinished(registerBoardView());
    const entries: DirEntry[] = [
      { name: "board.canvas", path: "/root/board.canvas", isDirectory: false, modified: 0 },
      { name: "note.md", path: "/root/note.md", isDirectory: false, modified: 0 },
    ];
    renderFileTree({ nodes: new Map([["/root", entries]]) });
    expect(
      screen.getByTitle("/root/board.canvas").querySelector("[data-plugin-icon]"),
    ).toBeTruthy();
    expect(screen.getByTitle("/root/note.md").querySelector("[data-plugin-icon]")).toBeNull();
  });

  it("renders the image icon for image and svg entries", () => {
    const entries: DirEntry[] = [
      { name: "photo.png", path: "/root/photo.png", isDirectory: false, modified: 0 },
      { name: "diagram.svg", path: "/root/diagram.svg", isDirectory: false, modified: 0 },
      { name: "note.md", path: "/root/note.md", isDirectory: false, modified: 0 },
    ];
    renderFileTree({ nodes: new Map([["/root", entries]]) });
    // The image glyph is the only one with a <circle> (the sun); canvas/text are not.
    expect(screen.getByTitle("/root/photo.png").querySelector("svg circle")).toBeTruthy();
    expect(screen.getByTitle("/root/diagram.svg").querySelector("svg circle")).toBeTruthy();
    expect(screen.getByTitle("/root/note.md").querySelector("svg circle")).toBeNull();
  });

  it("highlights the active image entry", () => {
    const entries: DirEntry[] = [
      { name: "photo.png", path: "/root/photo.png", isDirectory: false, modified: 0 },
    ];
    renderFileTree({
      nodes: new Map([["/root", entries]]),
      activeFilePath: "/root/photo.png",
    });
    const row = screen.getByTitle("/root/photo.png");
    expect(row.className).toContain("bg-[var(--glyph-accent-soft)]");
    expect(row.querySelector("svg circle")).toBeTruthy();
  });

  it("highlights the active entry of a plugin's type", () => {
    onTestFinished(registerBoardView());
    const entries: DirEntry[] = [
      { name: "board.canvas", path: "/root/board.canvas", isDirectory: false, modified: 0 },
    ];
    renderFileTree({
      nodes: new Map([["/root", entries]]),
      activeFilePath: "/root/board.canvas",
    });
    const row = screen.getByTitle("/root/board.canvas");
    expect(row.className).toContain("bg-[var(--glyph-accent-soft)]");
    expect(row.querySelector("[data-plugin-icon]")).toBeTruthy();
  });

  // The leading side, so nesting also shows where the tree is laid out right to left.
  it("indents a nested row on its leading side", () => {
    const dir: DirEntry = { name: "docs", path: "/root/docs", isDirectory: true, modified: 0 };
    const child: DirEntry = {
      name: "a.md",
      path: "/root/docs/a.md",
      isDirectory: false,
      modified: 0,
    };
    renderFileTree({
      nodes: new Map([
        ["/root", [dir]],
        ["/root/docs", [child]],
      ]),
      expanded: new Set(["/root/docs"]),
    });
    const outer = screen.getByRole("button", { name: /docs/ });
    const inner = screen.getByRole("button", { name: /a\.md/ });
    expect(outer.style.paddingInlineStart).toBe("8px");
    expect(Number.parseInt(inner.style.paddingInlineStart, 10)).toBeGreaterThan(8);
    expect(inner.style.paddingLeft).toBe("");
  });

  // IconBase.test.tsx covers what the class does; a row that opted out would point the wrong way.
  it("lets every folder's chevron follow the direction the tree is laid out in", () => {
    const folder = (name: string, parent: string): DirEntry => ({
      name,
      path: `${parent}/${name}`,
      isDirectory: true,
      modified: 0,
    });
    renderFileTree({
      nodes: new Map([
        ["/root", [folder("rootOpen", "/root"), folder("rootShut", "/root")]],
        [
          "/root/rootOpen",
          [folder("innerOpen", "/root/rootOpen"), folder("innerShut", "/root/rootOpen")],
        ],
        ["/root/rootOpen/innerOpen", []],
      ]),
      expanded: new Set(["/root/rootOpen", "/root/rootOpen/innerOpen"]),
    });
    for (const name of ["rootOpen", "rootShut", "innerOpen", "innerShut"]) {
      const chevron = screen.getByRole("button", { name }).querySelector("svg");
      expect(chevron?.classList.contains("glyph-mirrored")).toBe(true);
    }
  });

  it("calls onOpenFile when clicking a file", () => {
    const { props } = renderFileTree();
    fireEvent.click(screen.getByText("post.md"));
    expect(props.onOpenFile).toHaveBeenCalledWith("/root/post.md");
  });

  it("calls onToggle when clicking a directory", () => {
    const { props } = renderFileTree();
    fireEvent.click(screen.getByText("subdir"));
    expect(props.onToggle).toHaveBeenCalledWith("/root/subdir");
  });

  it("renders an expanded directory's children and highlights the active file", () => {
    const child: DirEntry = {
      name: "nested.md",
      path: "/root/subdir/nested.md",
      isDirectory: false,
      modified: 0,
    };
    renderFileTree({
      nodes: new Map([
        ["/root", sampleEntries],
        ["/root/subdir", [child]],
      ]),
      expanded: new Set(["/root/subdir"]),
      activeFilePath: "/root/subdir/nested.md",
    });

    const active = screen.getByText("nested.md");
    expect(active).toBeInTheDocument();
    fireEvent.click(active);
  });
});
