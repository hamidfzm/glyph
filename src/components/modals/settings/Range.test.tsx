import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Range } from "./Range";

it("fills the track up to the value and reports a change as a number", () => {
  const onChange = vi.fn();
  render(
    <Range label="Speed" value={2} min={1} max={5} step={1} display="2x" onChange={onChange} />,
  );
  const slider = screen.getByRole("slider", { name: "Speed" });
  expect(slider.style.getPropertyValue("--fill")).toBe("25%");
  expect(screen.getByText("2x")).toBeInTheDocument();

  fireEvent.change(slider, { target: { value: "4" } });
  expect(onChange).toHaveBeenCalledWith(4);
});
