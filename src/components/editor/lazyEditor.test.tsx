import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { i18n } from "@/lib/i18n";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { MarkdownEditor, SplitView } from "./lazyEditor";

// The underlying components are mocked: MarkdownEditor boots a full CodeMirror
// instance, which is irrelevant here. These tests only exercise the lazy() +
// Suspense wrappers, i.e. that the dynamic chunk resolves and props flow through.
vi.mock("./MarkdownEditor", () => ({
  MarkdownEditor: ({ content }: { content: string }) => (
    <div data-testid="markdown-editor">{content}</div>
  ),
}));

vi.mock("./SplitView", () => ({
  SplitView: ({ content }: { content: string }) => <div data-testid="split-view">{content}</div>,
}));

describe("lazyEditor", { timeout: CHUNK_LOAD_TIMEOUT_MS }, () => {
  // First, while neither has loaded: each reads some of its text only once.
  it("shows an editor only once its text has loaded too", async () => {
    let finish = () => {};
    const text = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const load = vi.spyOn(i18n, "loadNamespaces").mockReturnValue(text);
    const props = { content: "body", onChange: () => {} };
    render(
      <>
        <MarkdownEditor {...props} />
        <SplitView {...props} searchOpen={false} onSearchClose={() => {}} />
      </>,
    );
    await act(async () => {
      await Promise.all([import("./MarkdownEditor"), import("./SplitView")]);
    });
    expect(load).toHaveBeenCalledWith("settings");
    expect(screen.queryByText("body")).toBeNull();
    finish();
    await waitFor(() => expect(screen.getAllByText("body")).toHaveLength(2), {
      timeout: CHUNK_LOAD_TIMEOUT_MS,
    });
    load.mockRestore();
  });

  it("lazily renders the MarkdownEditor", async () => {
    render(<MarkdownEditor content="editor body" onChange={() => {}} />);
    await waitFor(
      () => expect(screen.getByTestId("markdown-editor")).toHaveTextContent("editor body"),
      {
        timeout: CHUNK_LOAD_TIMEOUT_MS,
      },
    );
  });

  it("lazily renders the SplitView", async () => {
    render(
      <SplitView
        content="split body"
        onChange={() => {}}
        searchOpen={false}
        onSearchClose={() => {}}
      />,
    );
    await waitFor(() => expect(screen.getByTestId("split-view")).toHaveTextContent("split body"), {
      timeout: CHUNK_LOAD_TIMEOUT_MS,
    });
  });
});
