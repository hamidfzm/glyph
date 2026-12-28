import { render, screen } from "@testing-library/react";
import { useLayoutEffect, useRef } from "react";
import { expect, it } from "vitest";
import { useHeldFocus } from "./useHeldFocus";

function Surface({ held }: { held: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useHeldFocus(held, () => ref.current);
  return (
    <div role="dialog" aria-modal="true">
      <button type="button" ref={ref}>
        Surface
      </button>
    </div>
  );
}

/** Records where focus is once the surface shows, before a later effect or key. */
function App({ held, seen }: { held: boolean; seen: (string | null | undefined)[] }) {
  useLayoutEffect(() => {
    seen.push(document.activeElement?.textContent);
  });
  return (
    <>
      <button type="button">Document</button>
      <Surface held={held} />
    </>
  );
}

it("moves focus as the surface opens and closes, not after", () => {
  const seen: (string | null | undefined)[] = [];
  const { rerender } = render(<App held={false} seen={seen} />);
  screen.getByRole("button", { name: "Document" }).focus();
  rerender(<App held seen={seen} />);
  rerender(<App held={false} seen={seen} />);
  expect(seen.slice(1)).toEqual(["Surface", "Document"]);
});
