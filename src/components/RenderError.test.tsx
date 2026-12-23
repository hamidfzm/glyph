import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmbedContext } from "@/contexts/EmbedContext";
import { MAX_DEPTH } from "@/lib/markdown/rehypeDepthLimit";
import { expectConsole } from "@/test/consoleGuard";
import { AIChatMessage } from "./ai/AIChatMessage";
import { CanvasViewer } from "./canvas/CanvasViewer";
import { EmbedComponent } from "./markdown/EmbedComponent";
import { MarkdownContent } from "./markdown/MarkdownContent";
import { WikilinkPreviewBody } from "./markdown/WikilinkPreviewBody";
import { NotebookViewer } from "./notebook/NotebookViewer";
import { PluginDetail } from "./plugins/PluginDetail";

const TOO_DEEP = "<div>".repeat(600);
// react-markdown without raw HTML (AI replies, plugin READMEs) needs nested syntax.
const TOO_DEEP_SYNTAX = `${"> ".repeat(600)}deep`;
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

it("shows a document nested only in tags the sanitizer drops, such as MDX components", () => {
  render(<MarkdownContent content={`${'<Field name="a" />\n\n'.repeat(300)}# Last`} />);
  expect(screen.getByRole("heading", { name: "Last" })).toBeInTheDocument();
});

describe("content that fails to render fails alone", () => {
  it("in a notebook, leaving the other cells and outputs", () => {
    const cells = [
      { cell_type: "markdown", source: "# First" },
      { cell_type: "markdown", source: TOO_DEEP },
      {
        cell_type: "code",
        source: "1 + 1",
        outputs: [{ output_type: "display_data", data: { "text/html": TOO_DEEP } }],
      },
      { cell_type: "markdown", source: "# Last" },
    ];
    const content = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells });
    render(<NotebookViewer content={content} searchOpen={false} onSearchClose={vi.fn()} />);

    expect(screen.getAllByText(MESSAGE)).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "First" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Last" })).toBeInTheDocument();
  });

  it("in a canvas card, leaving the other cards", () => {
    const box = { x: 0, y: 0, width: 100, height: 100 };
    const nodes = [
      { id: "a", type: "text", text: TOO_DEEP, ...box },
      { id: "b", type: "text", text: "# Card", ...box },
    ];
    render(<CanvasViewer content={JSON.stringify({ nodes, edges: [] })} />);
    expect(screen.getByText(MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Card" })).toBeInTheDocument();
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

  it("in an AI reply, leaving its actions", () => {
    render(<AIChatMessage turn={{ id: 1, role: "assistant", content: TOO_DEEP_SYNTAX }} />);
    expect(screen.getByText(MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
  });

  it("in a plugin's README, leaving its details", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, text: async () => TOO_DEEP_SYNTAX })),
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
  });
});
