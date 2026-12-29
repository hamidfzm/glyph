import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MarkdownImage } from "@/components/markdown/MarkdownImage";
import { useLightbox } from "./LightboxContext";
import { LightboxProvider } from "./LightboxProvider";

// Loaded on demand in the app, which lazyLightbox.test.tsx covers.
vi.mock("@/components/markdown/lazyLightbox", () => import("@/components/markdown/Lightbox"));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    isFullscreen: () => Promise.resolve(false),
    setFullscreen: () => Promise.resolve(),
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve()) }));

function renderDoc() {
  return render(
    <LightboxProvider>
      <div className="markdown-body">
        <MarkdownImage filePath={undefined} src="https://example.com/a.png" alt="first" />
        <MarkdownImage filePath={undefined} src="https://example.com/b.png" alt="second" />
      </div>
    </LightboxProvider>,
  );
}

function Probe({ onClick }: { onClick: (lightbox: ReturnType<typeof useLightbox>) => void }) {
  const lightbox = useLightbox();
  return (
    <button type="button" onClick={() => onClick(lightbox)}>
      probe
    </button>
  );
}

describe("LightboxProvider", () => {
  it("marks images as zoomable and opens the lightbox on click", () => {
    renderDoc();
    const img = screen.getByAltText("first");
    expect(img).toHaveAttribute("data-zoomable", "true");

    fireEvent.click(img);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    // Opened at the clicked image, with the document's images for navigation.
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
  });

  it("opens at the index of the clicked image", () => {
    renderDoc();
    fireEvent.click(screen.getByAltText("second"));
    expect(screen.getByText("2 / 2")).toBeInTheDocument();
  });

  it("closes the lightbox so the overlay leaves the DOM", () => {
    renderDoc();
    fireEvent.click(screen.getByAltText("first"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("navigates between the document's images, updating the index", () => {
    renderDoc();
    fireEvent.click(screen.getByAltText("first"));
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText("2 / 2")).toBeInTheDocument();
  });

  it("leaves out an image of an app-only part, such as a live map's tiles", () => {
    const { container } = renderDoc();
    const block = document.createElement("div");
    block.setAttribute("data-fenced-language", "geojson");
    block.innerHTML =
      '<div data-export-ignore=""><img src="https://tile.openstreetmap.org/1/0/0.png" alt=""></div>';
    container.querySelector(".markdown-body")?.prepend(block);

    fireEvent.click(screen.getByAltText("first"));
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
  });

  it("falls back to the whole document when no image sits in a markdown-body", () => {
    render(
      <LightboxProvider>
        <MarkdownImage filePath={undefined} src="https://example.com/loose.png" alt="loose" />
      </LightboxProvider>,
    );
    fireEvent.click(screen.getByAltText("loose"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("opens a single source directly via openSrc (for rendered diagrams)", () => {
    render(
      <LightboxProvider>
        <Probe onClick={(lightbox) => lightbox?.openSrc("data:image/svg+xml,<svg/>", "diagram")} />
      </LightboxProvider>,
    );
    fireEvent.click(screen.getByText("probe"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("opens a table via openTable in its trigger's direction, refocusing the trigger on close", () => {
    const rows = (
      <tbody>
        <tr>
          <td>cell</td>
        </tr>
      </tbody>
    );
    render(
      <LightboxProvider>
        <Probe
          onClick={(lightbox) =>
            lightbox?.openTable(rows, screen.getByRole("button", { name: "probe" }))
          }
        />
      </LightboxProvider>,
    );
    const trigger = screen.getByRole("button", { name: "probe" });
    // happy-dom does not resolve dir="auto"; the document body would.
    trigger.style.direction = "rtl";
    const focus = vi.spyOn(trigger, "focus");
    fireEvent.click(trigger);
    // Or a button half out of sight moves the page.
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });

    const dialog = screen.getByRole("dialog", { name: "Table viewer" });
    expect(dialog.querySelector(".lightbox-table-scroller")).toHaveAttribute("dir", "rtl");
    expect(screen.getByRole("cell", { name: "cell" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("starts a fresh lightbox at actual size for each open", () => {
    renderDoc();
    fireEvent.click(screen.getByAltText("first"));
    fireEvent.keyDown(window, { key: "+" });
    expect(screen.getByText("125%")).toBeInTheDocument();

    // Reached by Tab behind the overlay: the dialog does not trap focus.
    fireEvent.click(screen.getByAltText("second"));
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(screen.getByText("2 / 2")).toBeInTheDocument();
  });

  it("leaves focus alone when an image lightbox closes", () => {
    renderDoc();
    const other = document.createElement("button");
    document.body.append(other);
    fireEvent.click(screen.getByAltText("first"));
    other.focus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(other).toHaveFocus();
    other.remove();
  });

  it("does nothing when opening an image that isn't in the document", () => {
    render(
      <LightboxProvider>
        <Probe onClick={(lightbox) => lightbox?.open(document.createElement("img"))} />
      </LightboxProvider>,
    );
    fireEvent.click(screen.getByText("probe"));
    // A detached image isn't found in the scope, so no lightbox opens.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
