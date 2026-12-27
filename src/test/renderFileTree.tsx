import { render } from "@testing-library/react";
import { type ComponentProps, createRef } from "react";
import { vi } from "vitest";
import { FileTree, type FileTreeHandle } from "@/components/layout/FileTree";
import { sampleEntries } from "@/test/fixtures/fileTree";

/** The tree over `sampleEntries` at `/root`, with every callback mocked. */
export function renderFileTree(overrides: Partial<ComponentProps<typeof FileTree>> = {}) {
  const props: ComponentProps<typeof FileTree> = {
    root: "/root",
    nodes: new Map([["/root", sampleEntries]]),
    expanded: new Set(),
    onToggle: vi.fn(),
    onOpenFile: vi.fn(),
    onOpenInNewWindow: vi.fn(),
    onCreateNote: vi.fn(async () => null),
    onCreateFromView: vi.fn(async () => null),
    onCreateFolder: vi.fn(async () => null),
    onRename: vi.fn(async () => null),
    onDuplicate: vi.fn(async () => null),
    onMove: vi.fn(),
    onMoveEntry: vi.fn(),
    onReveal: vi.fn(),
    onDelete: vi.fn(async () => true),
    ...overrides,
  };
  const ref = createRef<FileTreeHandle>();
  return { ...render(<FileTree ref={ref} {...props} />), props, ref };
}
