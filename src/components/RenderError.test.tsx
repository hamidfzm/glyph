import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmbedContext } from "@/contexts/EmbedContext";
import { MAX_DEPTH } from "@/lib/markdown/rehypeDepthLimit";
import { MAX_LAYOUTS } from "@/lib/markdown/rehypeLayoutLimit";
import { mountMarkdown } from "@/lib/plugins/markdownMounts";
import { expectConsole } from "@/test/consoleGuard";
import { AIChatMessage } from "./ai/AIChatMessage";
import { EmbedComponent } from "./markdown/EmbedComponent";
import { MarkdownContent } from "./markdown/MarkdownContent";
import { WikilinkPreviewBody } from "./markdown/WikilinkPreviewBody";
import { MarkdownMounts } from "./plugins/MarkdownMounts";
import { PluginDetail } from "./plugins/PluginDetail";

const TOO_DEEP = "<div>".repeat(600);
// react-markdown without raw HTML (AI replies, plugin READMEs) needs nested syntax.
const TOO_DEEP_SYNTAX = `${"> ".repeat(600)}deep`;
// Mounted as one image, so only the parser can refuse it.
const TOO_DEEP_SPANS = "![a ".repeat(200) + "](u)".repeat(200);
const MESSAGE = "Glyph could not display this content.";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke, convertFileSrc: (path: string) => path }));

beforeEach(() => {
  invoke.mockReset().mockResolvedValue(undefined);
  expectConsole(/Nested more than 160 levels/);
});

afterEach(() => vi.unstubAllGlobals());

// A wrapper added to a component must be charged for in `rehypeDepthLimit`: the
// limit is on what is mounted, plus the few elements around the document here.
it.each([
  ["plain elements", "<div>", 159],
  ["code blocks", "<pre>", 79],
  ["tables", "<table><tr><td>", 26],
])("mounts %s nested up to the limit, and no deeper", (_what, tags, count) => {
  render(<MarkdownContent content={`${tags.repeat(count)}deep`} />);
  let levels = 0;
  for (let el: Element | null = screen.getByText("deep"); el; el = el.parentElement) levels++;
  expect(levels).toBeGreaterThan(MAX_DEPTH - 10);
  expect(levels).toBeLessThan(MAX_DEPTH + 5);
});

it("mounts emphasis nested up to the limit, and no deeper", () => {
  const nested = (count: number) => "*a ".repeat(count) + "b*".repeat(count);
  const { container, rerender } = render(<MarkdownContent content={nested(158)} />);
  expect(container.querySelectorAll("em")).toHaveLength(158);
  rerender(<MarkdownContent content={nested(159)} />);
  expect(screen.getByText(MESSAGE)).toBeInTheDocument();
});

it("shows a document nested only in tags the sanitizer drops, such as MDX components", () => {
  render(<MarkdownContent content={`${'<Field name="a" />\n\n'.repeat(300)}# Last`} />);
  expect(screen.getByRole("heading", { name: "Last" })).toBeInTheDocument();
});

it("counts costly layouts through the notes that embed each other", async () => {
  const paths = ["/w/0.md", "/w/1.md", "/w/2.md"];
  const note = (next: number) =>
    `Note ${next - 1}\n\n${'<div style="display:grid">'.repeat(2)}<div data-embed-target="${next}" data-embed-path="/w/${next}.md"></div>`;
  invoke.mockImplementation(async (cmd: string, args: { path: string }) =>
    cmd === "read_file" ? note(paths.indexOf(args.path) + 1) : undefined,
  );
  const { container } = render(<MarkdownContent content={note(0)} workspaceFiles={paths} />);
  await waitFor(() => expect(screen.getByText("Note 2")).toBeInTheDocument());
  expect(container.querySelectorAll('[style*="grid"]')).toHaveLength(MAX_LAYOUTS);
});

describe("content that fails to render fails alone", () => {
  it("in markdown a plugin mounted, such as a canvas card, leaving the other cards", () => {
    const cards = [TOO_DEEP, "# Card"].map((markdown) => {
      const el = document.body.appendChild(document.createElement("div"));
      return { el, unmount: mountMarkdown({ el, markdown }) };
    });
    render(<MarkdownMounts />);
    expect(screen.getByText(MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Card" })).toBeInTheDocument();
    act(() => {
      for (const { el, unmount } of cards) {
        unmount();
        el.remove();
      }
    });
  });

  it("in an embedded note, leaving the note around it", async () => {
    invoke.mockImplementation(async (cmd: string) => (cmd === "read_file" ? TOO_DEEP : undefined));
    const embed = { "data-embed-path": "/w/Deep.md", "data-embed-target": "Deep" };
    render(
      <EmbedContext.Provider value={{ chain: [], workspaceFiles: ["/w/Deep.md"] }}>
        <p>Around it</p>
        <EmbedComponent {...embed} />
      </EmbedContext.Provider>,
    );
    await waitFor(() => expect(screen.getByText(MESSAGE)).toBeInTheDocument());
    expect(screen.getByText("Around it")).toBeInTheDocument();
  });

  // Each note is under the limit alone. Together the deep ones overflow React's
  // commit, and the plain ones still share the limit.
  it.each([
    ["deep notes", 150],
    ["plain notes", 1],
  ])("in a long chain of %s that embed each other", async (_what, levels) => {
    const paths = Array.from({ length: 60 }, (_, i) => `/w/${i}.md`);
    const note = (next: number) =>
      `Note ${next - 1}\n\n${"<div>".repeat(levels)}<div data-embed-target="${next}" data-embed-path="/w/${next}.md"></div>`;
    invoke.mockImplementation(async (cmd: string, args: { path: string }) =>
      cmd === "read_file" ? note(paths.indexOf(args.path) + 1) : undefined,
    );
    render(<MarkdownContent content={note(0)} workspaceFiles={paths} />);
    await waitFor(() => expect(screen.getByText(MESSAGE)).toBeInTheDocument());
    expect(screen.getByText("Note -1")).toBeInTheDocument();
  });

  it("in a hover preview", () => {
    render(
      <WikilinkPreviewBody
        state={{ status: "ready", content: TOO_DEEP }}
        path="/w/Deep.md"
        target="Deep"
        createNote={null}
      />,
    );
    expect(screen.getByText(MESSAGE)).toBeInTheDocument();
  });

  it.each([TOO_DEEP_SYNTAX, TOO_DEEP_SPANS])("in an AI reply, leaving its actions", (content) => {
    render(<AIChatMessage turn={{ id: 1, role: "assistant", content }} />);
    expect(screen.getByText(MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
  });

  it.each([TOO_DEEP_SYNTAX, TOO_DEEP_SPANS])(
    "in a plugin's README, leaving its details",
    async (readme) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: true, text: async () => readme })),
      );
      render(
        <PluginDetail
          entry={{ id: "demo", name: "Demo", version: "1.0.0" } as never}
          onBack={vi.fn()}
          onInstall={vi.fn()}
        />,
      );
      await waitFor(() => expect(screen.getByText(MESSAGE)).toBeInTheDocument());
      expect(screen.getByRole("button", { name: "Install" })).toBeInTheDocument();
    },
  );
});
