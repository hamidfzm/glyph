import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TabStrip } from "@/components/layout/TabStrip";
import { i18n } from "@/lib/i18n";
import type { Tab } from "@/lib/tabs";
import { TabsWrapper, tabsContextValue } from "@/test/fixtures/tabsContext";
import { useActiveTabInView } from "./useActiveTabInView";

let resized: () => void;
let shown: string[];

function Strip({ active }: { active: string | null }) {
  useActiveTabInView(active);
  return (
    <div>
      {["a", "b"].map((id) => (
        <div key={id} id={id} className="tab-item" data-active={id === active || undefined} />
      ))}
    </div>
  );
}

const inColumn = (active: string | null) => (
  <div className="document-column">
    <Strip active={active} />
  </div>
);

beforeEach(() => {
  shown = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      // As the browser does: observing reports the size at once.
      observe = () => resized();
      disconnect = () => {
        resized = () => {};
      };
    },
  );
  Element.prototype.scrollIntoView = function (this: Element) {
    shown.push(this.id);
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

it("shows the active tab at first, when another takes over, and when its room changes", () => {
  const { rerender, unmount } = render(inColumn("a"));
  expect(shown).toEqual(["a"]);
  rerender(inColumn("b"));
  expect(shown).toEqual(["a", "b"]);
  resized();
  expect(shown).toEqual(["a", "b", "b"]);
  unmount();
  resized();
  expect(shown).toHaveLength(3);
});

// A change of direction leaves WebKit's strip where it was scrolled to.
it("shows it again in another language", async () => {
  render(inColumn("a"));
  try {
    await act(() => i18n.changeLanguage("fa"));
    expect(shown).toEqual(["a", "a"]);
  } finally {
    await act(() => i18n.changeLanguage("en"));
  }
});

it("scrolls nothing with no tab active, or outside the app's shell", () => {
  render(inColumn(null)).unmount();
  render(<Strip active="a" />);
  expect(shown).toEqual([]);
});

it("is what the tab strip uses", () => {
  const tabs = ["a", "b"].map(
    (id): Tab => ({ id, kind: "plugin", view: "notes/board", root: "/notes", file: null }),
  );
  const strip = (activeTabId: string) => (
    <div className="document-column">
      <TabsWrapper value={tabsContextValue({ tabs, activeTabId })}>
        <TabStrip onContextMenu={vi.fn()} />
      </TabsWrapper>
    </div>
  );
  const { rerender } = render(strip("a"));
  expect(shown).toHaveLength(1);
  rerender(strip("b"));
  expect(shown).toHaveLength(2);
});
