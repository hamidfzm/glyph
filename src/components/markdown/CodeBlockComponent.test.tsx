import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LightboxContext } from "@/contexts/LightboxContext";
import { PluginsContext, type PluginsContextValue } from "@/contexts/PluginsContext";
import { createRegistry } from "@/lib/plugins/registry";
import type { FencedRendererContribution } from "@/lib/plugins/types";
import { CodeBlockComponent } from "./CodeBlockComponent";

const writeTextMock = vi.fn().mockResolvedValue(undefined);
Object.defineProperty(navigator, "clipboard", {
  value: { writeText: writeTextMock },
  configurable: true,
});

describe("CodeBlockComponent", () => {
  it("renders a normal pre element for code", () => {
    const { container } = render(
      <CodeBlockComponent>
        <code className="language-javascript">const x = 1;</code>
      </CodeBlockComponent>,
    );
    const pre = container.querySelector("pre");
    expect(pre).toBeTruthy();
  });

  it("renders a plugin-registered fenced language with its component", () => {
    // Use a language with no built-in handler so the plugin renderer is reached.
    const fencedRenderers = createRegistry<FencedRendererContribution>();
    fencedRenderers.register({
      language: "plantuml",
      render: ({ code }) => <div data-testid="plantuml">{code}</div>,
    });
    render(
      <PluginsContext.Provider value={{ fencedRenderers } as unknown as PluginsContextValue}>
        <CodeBlockComponent>
          <code className="language-plantuml">A -&gt; B</code>
        </CodeBlockComponent>
      </PluginsContext.Provider>,
    );
    expect(screen.getByTestId("plantuml").textContent).toBe("A -> B");
  });

  it("mounts a framework-free plugin renderer", () => {
    const fencedRenderers = createRegistry<FencedRendererContribution>();
    fencedRenderers.register({
      language: "plantuml",
      render: {
        mount: (el, { code }) => {
          el.textContent = `mounted ${code}`;
        },
      },
    });
    render(
      <PluginsContext.Provider value={{ fencedRenderers } as unknown as PluginsContextValue}>
        <CodeBlockComponent>
          <code className="language-plantuml">A</code>
        </CodeBlockComponent>
      </PluginsContext.Provider>,
    );
    expect(screen.getByText("mounted A")).toBeInTheDocument();
  });

  it("stamps a plugin block for export and hands it the lightbox only where one is in scope", () => {
    const fencedRenderers = createRegistry<FencedRendererContribution>();
    fencedRenderers.register({
      language: "plantuml",
      render: ({ openLightbox }) => (
        <button type="button" onClick={() => openLightbox?.("data:x", "diagram")}>
          {openLightbox ? "zoomable" : "static"}
        </button>
      ),
    });
    const plugins = { fencedRenderers } as unknown as PluginsContextValue;
    const block = (
      <CodeBlockComponent>
        <code className="language-plantuml">A -&gt; B</code>
      </CodeBlockComponent>
    );

    const { container, unmount } = render(
      <PluginsContext.Provider value={plugins}>{block}</PluginsContext.Provider>,
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.dataset.fencedLanguage).toBe("plantuml");
    expect(wrapper.dataset.fencedSource).toBe("A -> B");
    expect(screen.getByRole("button").textContent).toBe("static");
    unmount();

    const openSrc = vi.fn();
    render(
      <PluginsContext.Provider value={plugins}>
        <LightboxContext.Provider value={{ open: vi.fn(), openSrc, openTable: vi.fn() }}>
          {block}
        </LightboxContext.Provider>
      </PluginsContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "zoomable" }));
    expect(openSrc).toHaveBeenCalledWith("data:x", "diagram");
  });

  it("leaves mermaid as a plain code block while no plugin renders it", () => {
    // Mermaid is the Mermaid core plugin's job; with the plugin off the source shows as code.
    const { container } = render(
      <CodeBlockComponent>
        <code className="language-mermaid">graph TD; A--&gt;B;</code>
      </CodeBlockComponent>,
    );
    expect(container.querySelector("pre code")).toHaveTextContent("graph TD; A-->B;");
  });

  it("leaves d2 as a plain code block while no plugin renders it", () => {
    // D2 is the D2 core plugin's job; with the plugin off the source shows as code.
    const { container } = render(
      <CodeBlockComponent>
        <code className="language-d2">a {"->"} b</code>
      </CodeBlockComponent>,
    );
    expect(container.querySelector("pre code")).toHaveTextContent("a -> b");
  });

  it("renders a CSV table for csv code blocks", () => {
    render(
      <CodeBlockComponent>
        <code className="language-csv">{"name,age\nAlice,30"}</code>
      </CodeBlockComponent>,
    );
    expect(screen.getByRole("columnheader", { name: "name" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Alice" })).toBeInTheDocument();
  });

  it("renders a table for tsv code blocks", () => {
    render(
      <CodeBlockComponent>
        <code className="language-tsv">{"a\tb\n1\t2"}</code>
      </CodeBlockComponent>,
    );
    expect(screen.getByRole("columnheader", { name: "a" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "1" })).toBeInTheDocument();
  });

  it("does not render a copy button for csv blocks", () => {
    render(
      <CodeBlockComponent>
        <code className="language-csv">{"a,b\n1,2"}</code>
      </CodeBlockComponent>,
    );
    expect(screen.queryByRole("button", { name: "Copy code" })).not.toBeInTheDocument();
  });

  it("renders pre when children is not a valid element", () => {
    const { container } = render(<CodeBlockComponent>plain text</CodeBlockComponent>);
    const pre = container.querySelector("pre");
    expect(pre).toBeTruthy();
    expect(pre?.textContent).toBe("plain text");
  });

  it("renders pre when code has no className", () => {
    const { container } = render(
      <CodeBlockComponent>
        <code>some code</code>
      </CodeBlockComponent>,
    );
    const pre = container.querySelector("pre");
    expect(pre).toBeTruthy();
  });

  it("preserves extra pre props", () => {
    const { container } = render(
      <CodeBlockComponent className="custom-pre">
        <code>test</code>
      </CodeBlockComponent>,
    );
    const pre = container.querySelector("pre");
    expect(pre?.className).toBe("custom-pre");
  });

  describe("copy button", () => {
    it("renders a copy button for code blocks", () => {
      render(
        <CodeBlockComponent>
          <code className="language-javascript">const x = 1;</code>
        </CodeBlockComponent>,
      );
      expect(screen.getByRole("button", { name: "Copy code" })).toBeInTheDocument();
    });

    it("does not render a copy button when the code holds only empty elements", () => {
      render(
        <CodeBlockComponent>
          <code className="language-javascript">
            <span />
          </code>
        </CodeBlockComponent>,
      );
      expect(screen.queryByRole("button", { name: "Copy code" })).not.toBeInTheDocument();
    });

    it("does not render a copy button when code is empty", () => {
      render(
        <CodeBlockComponent>
          <code className="language-javascript">{""}</code>
        </CodeBlockComponent>,
      );
      expect(screen.queryByRole("button", { name: "Copy code" })).not.toBeInTheDocument();
    });

    afterEach(() => {
      writeTextMock.mockClear();
    });

    it("copies code text to clipboard on click", async () => {
      render(
        <CodeBlockComponent>
          <code className="language-javascript">const x = 1;</code>
        </CodeBlockComponent>,
      );

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
      });
      expect(writeTextMock).toHaveBeenCalledWith("const x = 1;");
    });

    it("shows copied feedback after clicking", async () => {
      render(
        <CodeBlockComponent>
          <code className="language-javascript">const x = 1;</code>
        </CodeBlockComponent>,
      );

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
      });
      expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    });

    it("reverts to copy icon after timeout", async () => {
      vi.useFakeTimers();

      render(
        <CodeBlockComponent>
          <code className="language-javascript">const x = 1;</code>
        </CodeBlockComponent>,
      );

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
      });
      expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(2000);
      });

      expect(screen.getByRole("button", { name: "Copy code" })).toBeInTheDocument();
      vi.useRealTimers();
    });

    it("restarts the revert timer when copied again before it fires", async () => {
      vi.useFakeTimers();

      render(
        <CodeBlockComponent>
          <code className="language-javascript">const x = 1;</code>
        </CodeBlockComponent>,
      );

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
      });
      expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();

      // Copy again while the 2s revert timer is still pending: the existing
      // timer is cleared and restarted, so the button stays in "Copied".
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copied" }));
      });
      expect(writeTextMock).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();

      vi.useRealTimers();
    });

    it("wraps pre in a code-block-wrapper div", () => {
      const { container } = render(
        <CodeBlockComponent>
          <code className="language-javascript">const x = 1;</code>
        </CodeBlockComponent>,
      );
      const wrapper = container.querySelector(".code-block-wrapper");
      expect(wrapper).toBeTruthy();
      expect(wrapper?.querySelector("pre")).toBeTruthy();
    });
  });
});

describe("CodeBlockComponent language label", () => {
  it.each([
    ["language-go", "Go"],
    ["language-json", "JSON"],
    ["hljs language-ts", "TypeScript"],
  ])("names a %s block %s", (className, label) => {
    const { container } = render(
      <CodeBlockComponent>
        <code className={className}>x</code>
      </CodeBlockComponent>,
    );
    expect(container.querySelector(".code-block-wrapper")).toHaveAttribute("data-language", label);
  });

  it("puts no label on a block with no language", () => {
    const { container } = render(
      <CodeBlockComponent>
        <code>x</code>
      </CodeBlockComponent>,
    );
    expect(container.querySelector(".code-block-wrapper")).not.toHaveAttribute("data-language");
  });

  // Search, quoting and the exports that walk the document read its text.
  it("keeps the label out of the block's text", () => {
    const { container } = render(
      <CodeBlockComponent>
        <code className="language-go">x</code>
      </CodeBlockComponent>,
    );
    expect(container.querySelector(".code-block-wrapper")?.textContent).toBe("x");
  });
});
