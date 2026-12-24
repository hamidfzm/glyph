import { render } from "@testing-library/react";
import { vi } from "vitest";
import { TabBar } from "@/components/layout/TabBar";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import type { TabsContextValue } from "@/contexts/TabsContext";
import type { FileTab } from "@/lib/tabs";
import { sidebarLayoutValue } from "./fixtures/sidebarLayout";
import { TabsWrapper, tabsContextValue } from "./fixtures/tabsContext";

// A tab no case is about. The strip only shows once there are two tabs, so
// this one keeps a single tab under test on screen.
const FILLER: FileTab = {
  id: "filler",
  kind: "file",
  file: {
    path: "/filler.md",
    content: "",
    scrollTop: 0,
    mode: "view",
    editContent: null,
    dirty: false,
    virtual: false,
    revision: 0,
  },
};

/** Render the tab strip over a tabs context holding `over` and inert defaults. */
export function renderTabStrip(over: Partial<TabsContextValue> = {}) {
  const value = tabsContextValue(over);
  return render(
    <TabsWrapper value={{ ...value, tabs: [...value.tabs, FILLER] }}>
      <SidebarLayoutContext.Provider value={sidebarLayoutValue()}>
        <TabBar onToggleAIChat={null} onOpenPalette={vi.fn()} />
      </SidebarLayoutContext.Provider>
    </TabsWrapper>,
  );
}
