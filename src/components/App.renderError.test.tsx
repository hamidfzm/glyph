import { EditorView } from "@codemirror/view";
import { invoke } from "@tauri-apps/api/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsContext } from "@/contexts/SettingsContext";
import { resetCliExportRunner } from "@/hooks/useCliExport";
import { resetCliExportRequestCache } from "@/lib/cliExport";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { CHUNK_LOAD_TIMEOUT_MS } from "@/test/chunkLoadTimeout";
import { expectConsole } from "@/test/consoleGuard";
import { restoreMatchMedia, stubMatchMedia } from "@/test/matchMedia";
import { type Invoker, makeInvoker } from "@/test/tabsHarness";
import { App } from "./App";
import type { DocumentViewPane as RealDocumentViewPane } from "./DocumentViewPane";
import { ErrorBoundary } from "./ErrorBoundary";

vi.mock("./DocumentViewPane", () => ({
  DocumentViewPane: (({ content }) => {
    if (content.includes("broken")) throw new Error("board exploded");
    return <div>board</div>;
  }) satisfies typeof RealDocumentViewPane,
}));

// Deep enough to overflow the stack inside react-markdown, as a hostile or
// machine-made document can. That starts between 2,500 and 6,000 levels, later
// once the code is warm, and more than this mostly slows the tests.
const TOO_DEEP = `<svg>${"<g>".repeat(10_000)}`;
const MESSAGE = "Glyph could not display this content.";

// Shallow enough for react-markdown, deep enough to overflow React's commit,
// where no error boundary catches it.
const TOO_DEEP_TO_MOUNT = "<div>".repeat(1500);

const files: Record<string, string> = {
  "/notes/good.md": "# Good note",
  "/notes/deep.md": TOO_DEEP,
  "/notes/mount.md": TOO_DEEP_TO_MOUNT,
  "/notes/plain.md": "# Plain note",
  "/notes/board.canvas": "broken",
};

/** Launch the whole app, inside the root boundary main.tsx gives it, on `paths`. */
function launch(paths: string[], commands: Record<string, Invoker> = {}) {
  vi.mocked(invoke).mockImplementation(
    makeInvoker({
      take_pending_opens: async () => paths.map((path) => ({ kind: "file", path })),
      read_file: async (_cmd, args) => files[String(args?.path)],
      ...commands,
    }) as typeof invoke,
  );
  const settings = {
    settings: DEFAULT_SETTINGS,
    updateSettings: vi.fn(),
    resetSettings: vi.fn(),
    flushSettings: async () => true,
    loaded: true,
  };
  return render(
    <ErrorBoundary fallback={<div>whole window lost</div>}>
      <SettingsContext.Provider value={settings}>
        <App />
      </SettingsContext.Provider>
    </ErrorBoundary>,
  );
}

// Asked again on every try: a lazy plugin landing renders the message anew.
function messageShown() {
  return waitFor(() => expect(screen.getByText(MESSAGE)).toBeInTheDocument());
}

function writesTo(path: string): unknown[] {
  return vi
    .mocked(invoke)
    .mock.calls.filter(
      ([cmd, args]) => cmd === "write_file" && (args as { path: string }).path === path,
    )
    .map(([, args]) => (args as { content: string }).content);
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  resetCliExportRequestCache();
  resetCliExportRunner();
  stubMatchMedia(true);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ plugins: [] }) })),
  );
  // Not the depth limit's refusal: it shows the same message, so a test that
  // means to overflow has to fail when it is refused instead.
  expectConsole(/Maximum call stack size exceeded/, /board exploded/);
});

afterEach(() => {
  restoreMatchMedia();
  vi.unstubAllGlobals();
  resetCliExportRequestCache();
});

// The whole app renders in each test, and one cut off by a timeout goes on
// waiting inside the next, which can then fail too.
const TIMEOUT_MS = CHUNK_LOAD_TIMEOUT_MS + 5000;

describe("a document whose render throws", { timeout: TIMEOUT_MS }, () => {
  it("keeps the sidebar of the open folder", async () => {
    launch([], {
      take_pending_opens: async () => [
        { kind: "folder", path: "/notes" },
        { kind: "file", path: "/notes/deep.md" },
      ],
      read_directory: async () => [{ name: "good.md", path: "/notes/good.md", isDirectory: false }],
    });
    await messageShown();
    fireEvent.click(await screen.findByText("good.md"));
    expect(await screen.findByRole("heading", { name: "Good note" })).toBeInTheDocument();
  });

  it.each([
    ["overflows the stack in its render", "/notes/deep.md", []],
    ["would overflow it once mounted", "/notes/mount.md", [/Nested more than 160 levels/]],
  ])(
    "keeps the tabs, toolbar and status bar when it %s, and another tab still opens",
    async (_how, path, refusal) => {
      expectConsole(...refusal);
      launch(["/notes/good.md", path]);

      await messageShown();
      expect(screen.queryByText("whole window lost")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Edit mode" })).toBeInTheDocument();
      expect(document.querySelector(".status-bar")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "good.md" }));
      expect(await screen.findByRole("heading", { name: "Good note" })).toBeInTheDocument();
      expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
    },
  );

  it(
    "keeps the split editor, saves what was typed, and recovers once the text renders again",
    async () => {
      launch(["/notes/plain.md"]);
      await screen.findByRole("heading", { name: "Plain note" });
      fireEvent.click(screen.getByRole("button", { name: "Split mode" }));
      await waitFor(() => expect(document.querySelector(".cm-editor")).toBeInTheDocument(), {
        timeout: CHUNK_LOAD_TIMEOUT_MS,
      });
      const editor = EditorView.findFromDOM(document.querySelector<HTMLElement>(".cm-editor")!)!;
      const typed = `A line typed just before\n\n${TOO_DEEP}`;

      act(() => {
        editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: typed } });
      });
      await messageShown();
      expect(editor.dom).toBeInTheDocument();
      await waitFor(() => expect(writesTo("/notes/plain.md")).toEqual([typed]), { timeout: 5000 });

      act(() => {
        editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: "# Fixed" } });
      });
      expect(await screen.findByRole("heading", { name: "Fixed" })).toBeInTheDocument();
      expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
    },
    CHUNK_LOAD_TIMEOUT_MS + 15_000,
  );

  it("saves what was typed when the tab closes on it", async () => {
    launch(["/notes/plain.md"]);
    await screen.findByRole("heading", { name: "Plain note" });
    fireEvent.click(screen.getByRole("button", { name: "Split mode" }));
    await waitFor(() => expect(document.querySelector(".cm-editor")).toBeInTheDocument(), {
      timeout: CHUNK_LOAD_TIMEOUT_MS,
    });
    const editor = EditorView.findFromDOM(document.querySelector<HTMLElement>(".cm-editor")!)!;
    act(() => {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: TOO_DEEP } });
    });
    await messageShown();
    // The only tab has no strip: its name opens the menu that closes it.
    fireEvent.click(screen.getByRole("button", { name: /Actions for plain\.md/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Close" }));
    await waitFor(() => expect(writesTo("/notes/plain.md")).toEqual([TOO_DEEP]));
  });

  it("contains a pane that does not render through the Markdown component", async () => {
    launch(["/notes/good.md", "/notes/board.canvas"]);

    await messageShown();
    fireEvent.click(screen.getByRole("button", { name: "good.md" }));
    expect(await screen.findByRole("heading", { name: "Good note" })).toBeInTheDocument();
  });

  it.each(["html", "epub"])(
    "fails a command line export to %s with the reason, and writes nothing",
    async (format) => {
      launch(["/notes/deep.md"], {
        get_cli_export: async () => ({
          input: "/notes/deep.md",
          format,
          output: `/out/deep.${format}`,
        }),
      });

      await waitFor(
        () =>
          expect(invoke).toHaveBeenCalledWith("finish_cli_export", {
            code: 1,
            message: `Export failed: ${MESSAGE}`,
          }),
        { timeout: CHUNK_LOAD_TIMEOUT_MS },
      );
      const commands = vi.mocked(invoke).mock.calls.map(([cmd]) => cmd);
      expect(commands.filter((cmd) => cmd.startsWith("write_"))).toEqual([]);
    },
  );
});
