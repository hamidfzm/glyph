import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { useTitleBarLead } from "./useTitleBarLead";

let resized: () => void;
let edges: { left: number; right: number };

function Shell() {
  const ref = useTitleBarLead(true);
  return (
    <>
      <div ref={ref} data-testid="lead" />
      <div className="tab-item" data-active />
      <div className="document-column" />
    </>
  );
}

const shell = (over?: Parameters<typeof sidebarLayoutValue>[0]) => (
  <SidebarLayoutContext.Provider value={sidebarLayoutValue(over)}>
    <Shell />
  </SidebarLayoutContext.Provider>
);

function renderShell() {
  return render(shell()).getByTestId("lead");
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    // The lead starts after the 80px the traffic lights take.
    return (this.className === "document-column" ? edges : { left: 80, right: 1000 }) as DOMRect;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.dir = "";
});

it("ends where the document's column starts, and follows it", () => {
  edges = { left: 224, right: 1000 };
  const lead = renderShell();
  expect(lead.style.width).toBe("144px");
  edges = { left: 300, right: 1000 };
  resized();
  expect(lead.style.width).toBe("220px");
});

// The outline changes sides: the column moves, and is as wide as before.
it.each([{ sidebarLayout: "beside" as const }, { swapSidebarSides: true }])(
  "follows the column to where %o puts it",
  (change) => {
    edges = { left: 224, right: 1000 };
    const { getByTestId, rerender } = render(shell());
    edges = { left: 484, right: 1260 };
    rerender(shell(change));
    expect(getByTestId("lead").style.width).toBe("404px");
  },
);

it("shows the active tab once the strip has its new room", () => {
  edges = { left: 224, right: 1000 };
  const widths: string[] = [];
  const show = vi.fn(() => widths.push(screen.getByTestId("lead").style.width));
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(show);
  const { rerender } = render(shell());
  edges = { left: 484, right: 1260 };
  rerender(shell({ swapSidebarSides: true }));
  expect(widths).toEqual(["144px", "404px"]);
});

it("takes no width when the column starts before it", () => {
  edges = { left: 28, right: 1000 };
  expect(renderShell().style.width).toBe("0px");
});

it("measures from the right once the language runs right to left", async () => {
  edges = { left: 224, right: 1000 };
  const lead = renderShell();
  edges = { left: 0, right: 776 };
  document.documentElement.dir = "rtl";
  await vi.waitFor(() => expect(lead.style.width).toBe("224px"));
});
