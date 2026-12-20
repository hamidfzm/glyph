import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ColorSchemeStyle } from "@/components/plugins/ColorSchemeStyle";
import { PluginStyles } from "@/components/plugins/PluginStyles";
import { onPluginAppStateChange } from "@/lib/plugins/appState";
import { createRegistry } from "@/lib/plugins/registry";
import type { StyleContribution } from "@/lib/plugins/types";
import { colorSchemeHarness } from "@/test/colorSchemeHarness";
import { usePluginThemeBridge } from "./usePluginThemeBridge";

function Bridge() {
  usePluginThemeBridge();
  return null;
}

/** What a plugin reads each time it is told the colors changed. */
function recordTextColor() {
  const colors: string[] = [];
  const stop = onPluginAppStateChange("theme", () => {
    const styles = getComputedStyle(document.documentElement);
    colors.push(styles.getPropertyValue("--color-text-primary").trim());
  });
  return { colors, stop };
}

let stop = () => {};

afterEach(() => {
  stop();
  // A still-mounted bridge would see the class leave outside act.
  cleanup();
  document.documentElement.classList.remove("dark");
});

describe("usePluginThemeBridge", () => {
  it("tells plugins once a plugin stylesheet is in the document, and when it leaves", () => {
    const styles = createRegistry<StyleContribution>();
    const { wrapper } = colorSchemeHarness({ plugins: { styles } });
    render(
      <>
        <Bridge />
        <PluginStyles />
      </>,
      { wrapper },
    );
    const recorded = recordTextColor();
    stop = recorded.stop;

    let remove = () => {};
    act(() => {
      remove = styles.register({ css: ":root { --color-text-primary: #123456; }" });
    });
    expect(recorded.colors).toEqual(["#123456"]);

    act(() => remove());
    expect(recorded.colors).toEqual(["#123456", ""]);
  });

  it("tells plugins once the picked color scheme applies", () => {
    const { wrapper, offer } = colorSchemeHarness({ saved: { id: "p:ink", label: "Ink" } });
    render(
      <>
        <Bridge />
        <ColorSchemeStyle />
      </>,
      { wrapper },
    );
    const recorded = recordTextColor();
    stop = recorded.stop;

    act(() => {
      offer("p", "ink", "Ink", ":root { --color-text-primary: #654321; }");
    });
    expect(recorded.colors).toEqual(["#654321"]);
  });

  it("tells plugins when the app switches between light and dark", async () => {
    const { wrapper } = colorSchemeHarness();
    render(<Bridge />, { wrapper });
    const listener = vi.fn();
    stop = onPluginAppStateChange("theme", listener);

    // The class is watched by a MutationObserver, which reports after the change.
    await act(async () => document.documentElement.classList.add("dark"));
    expect(listener).toHaveBeenCalledOnce();
  });

  it("works without a plugins provider", () => {
    expect(() => render(<Bridge />)).not.toThrow();
  });
});
