import { act, render, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { expect, it, vi } from "vitest";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { expectConsole } from "@/test/consoleGuard";
import { Lightbox } from "./lazyLightbox";

const viewer = vi.hoisted(() => ({ fails: false }));
vi.mock("./Lightbox", async () => {
  const { useHeldFocus } = await import("@/hooks/useHeldFocus");
  return {
    Lightbox: () => {
      if (viewer.fails) throw new Error("no viewer");
      const ref = useRef<HTMLDivElement>(null);
      useHeldFocus(true, () => ref.current);
      return (
        <div ref={ref} role="dialog" aria-modal="true" aria-label="The viewer" tabIndex={-1} />
      );
    },
  };
});

const items = [{ kind: "image" as const, src: "a.png", alt: "" }];

const props = { items, index: 0, onIndexChange: vi.fn(), onClose: vi.fn() };

// WebKit leaves the focus and the caret in the editor when an image is clicked.
it(
  "keeps the focus from the editor while it loads and once it has, and gives it back",
  async () => {
    const root = document.body.appendChild(document.createElement("div"));
    root.id = "root";
    const editor = root.appendChild(document.createElement("div"));
    editor.contentEditable = "true";
    editor.tabIndex = 0;
    const openViewer = () => {
      editor.focus();
      getSelection()?.setPosition(editor);
      return render(<Lightbox {...props} />);
    };

    const { unmount } = openViewer();
    expect(screen.getByRole("dialog")).toHaveFocus();
    expect(getSelection()?.rangeCount).toBe(0);
    act(() => editor.focus());
    expect(screen.getByRole("dialog")).toHaveFocus();
    expect(
      await screen.findByRole("dialog", { name: "The viewer" }, { timeout: CHUNK_LOAD_TIMEOUT_MS }),
    ).toHaveFocus();
    unmount();
    expect(editor).toHaveFocus();

    // Its code is there at once from now on.
    const again = openViewer();
    expect(screen.getByRole("dialog", { name: "The viewer" })).toHaveFocus();
    again.unmount();
    expect(editor).toHaveFocus();
    root.remove();
  },
  CHUNK_LOAD_TIMEOUT_MS,
);

it(
  "closes one that fails, and leaves the document up",
  async () => {
    expectConsole(/no viewer/);
    viewer.fails = true;
    const onClose = vi.fn();
    render(
      <>
        <p>The document</p>
        <Lightbox {...props} onClose={onClose} />
      </>,
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce(), { timeout: CHUNK_LOAD_TIMEOUT_MS });
    expect(screen.getByText("The document")).toBeInTheDocument();
  },
  CHUNK_LOAD_TIMEOUT_MS,
);
