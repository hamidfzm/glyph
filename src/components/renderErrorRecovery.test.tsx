import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { PluginsContext } from "@/contexts/PluginsContext";
import { createRegistry } from "@/lib/plugins/registry";
import type { MarkdownPlugin } from "@/lib/plugins/types";
import { expectConsole } from "@/test/consoleGuard";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import { AIChatMessage } from "./ai/AIChatMessage";
import { MarkdownContent } from "./markdown/MarkdownContent";

const MESSAGE = "Glyph could not display this content.";

interface Node {
  type: string;
  tagName: string;
  properties: object;
  children: Node[];
}

/** Wraps the document in more levels than can be mounted, as a faulty plugin might. */
const rehypeTooDeep: MarkdownPlugin = () => (tree: unknown) => {
  const root = tree as Node;
  for (let i = 0; i < 600; i++) {
    const { children } = root;
    root.children = [{ type: "element", tagName: "div", properties: {}, children }];
  }
};

beforeEach(() => {
  expectConsole(/Nested more than 256 levels/, /plugin exploded/);
});

describe("a render error", () => {
  it("covers a plugin that nests the document too deep, and goes when the plugin does", () => {
    const rehypePlugins = createRegistry<MarkdownPlugin>();
    const dispose = rehypePlugins.register(rehypeTooDeep);
    render(
      <PluginsContext.Provider value={pluginsContextValue({ rehypePlugins })}>
        <MarkdownContent content="# Title" />
      </PluginsContext.Provider>,
    );
    expect(screen.getByText(MESSAGE)).toBeInTheDocument();

    act(() => dispose());
    expect(screen.getByRole("heading", { name: "Title" })).toBeInTheDocument();
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
  });

  it("goes when the Markdown syntax plugin that threw does", () => {
    const remarkPlugins = createRegistry<MarkdownPlugin>();
    const dispose = remarkPlugins.register(() => () => {
      throw new Error("plugin exploded");
    });
    render(
      <PluginsContext.Provider value={pluginsContextValue({ remarkPlugins })}>
        <MarkdownContent content="# Title" />
      </PluginsContext.Provider>,
    );
    expect(screen.getByText(MESSAGE)).toBeInTheDocument();

    act(() => dispose());
    expect(screen.getByRole("heading", { name: "Title" })).toBeInTheDocument();
  });

  it("goes when an AI reply's text changes", () => {
    const reply = (content: string) => (
      <AIChatMessage turn={{ id: 1, role: "assistant", content }} />
    );
    const { rerender } = render(reply(`${"> ".repeat(600)}deep`));
    expect(screen.getByText(MESSAGE)).toBeInTheDocument();
    rerender(reply("# Answer"));
    expect(screen.getByRole("heading", { name: "Answer" })).toBeInTheDocument();
  });
});
