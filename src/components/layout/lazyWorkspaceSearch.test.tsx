import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { takeFocus } from "@/lib/takeFocus";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { searchController } from "@/test/fixtures/workspaceSearch";
import { WorkspaceSearch } from "./lazyWorkspaceSearch";

// Last in line for the focus is the editor, which would take what is typed next.
it("keeps the focus from the editor while its code loads", async () => {
  document.body.innerHTML = `<div contenteditable="true" tabindex="0">text</div>
    <div aria-modal="true"><input /></div>`;
  const editor = document.querySelector("div") as HTMLElement;
  editor.focus();
  getSelection()?.setPosition(editor);
  const closePalette = takeFocus(document.querySelector("input"));

  render(
    <SidebarLayoutContext.Provider value={sidebarLayoutValue()}>
      <WorkspaceSearch
        workspaceRoot="/ws"
        search={searchController({ open: true, focusWanted: true })}
        onClose={vi.fn()}
      />
    </SidebarLayoutContext.Provider>,
  );
  closePalette();
  expect(editor).not.toHaveFocus();
  expect(getSelection()?.rangeCount).toBe(0);
  expect(await screen.findByRole("textbox", { name: "Workspace search query" })).toHaveFocus();
});
