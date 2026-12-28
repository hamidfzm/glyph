import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ViewedDocument } from "@/lib/plugins/types";
import { boardView } from "@/test/fixtures/boardView";
import { useDocumentViewMount } from "./useDocumentViewMount";

let viewed: ViewedDocument | undefined;
const props = {
  view: boardView({
    mount: (_el, document) => {
      viewed = document;
    },
  }),
  filePath: "/a.canvas",
  content: "{}",
  mode: "edit" as const,
  onError: vi.fn(),
};

function Host({ onCommit }: { onCommit?: (text: string) => boolean }) {
  return <div ref={useDocumentViewMount({ ...props, onCommit })} />;
}

it("reports an edit as not landed once the app takes no more of them", () => {
  const onCommit = vi.fn(() => true);
  const { rerender } = render(<Host onCommit={onCommit} />);
  expect(viewed?.commit("one")).toBe(true);
  rerender(<Host />);
  expect(viewed?.commit("two")).toBe(false);
  expect(onCommit).toHaveBeenCalledExactlyOnceWith("one");
});
