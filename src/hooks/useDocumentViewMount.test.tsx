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

it("hands an edit to the app's latest handler, and reports it as not landed without one", () => {
  const first = vi.fn(() => true);
  const second = vi.fn(() => true);
  const { rerender } = render(<Host onCommit={first} />);
  rerender(<Host onCommit={second} />);
  expect(viewed?.commit("one")).toBe(true);
  expect(second).toHaveBeenCalledExactlyOnceWith("one");
  rerender(<Host />);
  expect(viewed?.commit("two")).toBe(false);
  expect(first).not.toHaveBeenCalled();
});
