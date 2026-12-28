import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { expectConsole } from "@/test/consoleGuard";
import { Lightbox } from "./lazyLightbox";

const viewer = vi.hoisted(() => ({ fails: false }));
vi.mock("./Lightbox", () => ({
  Lightbox: () => {
    if (viewer.fails) throw new Error("no viewer");
    return <div role="dialog" aria-label="The viewer" />;
  },
}));

const items = [{ kind: "image" as const, src: "a.png", alt: "" }];

it(
  "shows the viewer once it has loaded",
  async () => {
    render(<Lightbox items={items} index={0} onIndexChange={vi.fn()} onClose={vi.fn()} />);
    expect(
      await screen.findByRole("dialog", { name: "The viewer" }, { timeout: CHUNK_LOAD_TIMEOUT_MS }),
    ).toBeInTheDocument();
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
        <Lightbox items={items} index={0} onIndexChange={vi.fn()} onClose={onClose} />
      </>,
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce(), { timeout: CHUNK_LOAD_TIMEOUT_MS });
    expect(screen.getByText("The document")).toBeInTheDocument();
  },
  CHUNK_LOAD_TIMEOUT_MS,
);
