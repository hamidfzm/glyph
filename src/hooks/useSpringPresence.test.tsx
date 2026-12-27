import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { restoreMatchMedia, stubMatchMedia } from "@/test/matchMedia";
import { restoreRaf, stubRaf } from "@/test/raf";
import { useSpringPresence } from "./useSpringPresence";

function Probe({ open }: { open: boolean }) {
  const presence = useSpringPresence(open);
  if (!presence.mounted) return null;
  return <div data-testid="surface" ref={presence.ref} />;
}

afterEach(() => {
  restoreRaf();
  restoreMatchMedia();
});

describe("useSpringPresence", () => {
  it("renders nothing while closed", () => {
    stubRaf();
    render(<Probe open={false} />);
    expect(screen.queryByTestId("surface")).not.toBeInTheDocument();
  });

  it("mounts hidden and springs open to 1", () => {
    const raf = stubRaf();
    render(<Probe open />);
    const surface = screen.getByTestId("surface");
    expect(surface.style.getPropertyValue("--presence")).toBe("0");
    act(() => raf.settle());
    expect(surface.style.getPropertyValue("--presence")).toBe("1");
    expect(surface.hasAttribute("inert")).toBe(false);
  });

  it("keeps the node mounted through the exit, then unmounts", () => {
    const raf = stubRaf();
    const { rerender } = render(<Probe open />);
    act(() => raf.settle());

    rerender(<Probe open={false} />);
    const surface = screen.getByTestId("surface");
    expect(surface.hasAttribute("inert")).toBe(true);
    act(() => raf.frame());
    expect(screen.getByTestId("surface")).toBeInTheDocument();
    act(() => raf.settle());
    expect(screen.queryByTestId("surface")).not.toBeInTheDocument();
  });

  it("reopening mid-close reverses in place without unmounting", () => {
    const raf = stubRaf();
    const { rerender } = render(<Probe open />);
    act(() => raf.settle());

    rerender(<Probe open={false} />);
    act(() => raf.frame());
    const surface = screen.getByTestId("surface");
    const midway = Number(surface.style.getPropertyValue("--presence"));
    expect(midway).toBeLessThan(1);

    rerender(<Probe open />);
    expect(screen.getByTestId("surface")).toBe(surface);
    expect(surface.hasAttribute("inert")).toBe(false);
    act(() => raf.frame());
    const resumed = Number(surface.style.getPropertyValue("--presence"));
    expect(resumed).toBeGreaterThan(0);
    expect(resumed).toBeLessThan(1);
    act(() => raf.settle());
    expect(surface.style.getPropertyValue("--presence")).toBe("1");
  });

  it("is as good as open, and closed again, in 200 ms", () => {
    const raf = stubRaf();
    fireEvent.pointerDown(document.body);
    const { rerender } = render(<Probe open />);
    const run200ms = () => act(() => Array.from({ length: 12 }, () => raf.frame()));
    const surface = screen.getByTestId("surface");
    const presence = () => Number(surface.style.getPropertyValue("--presence"));
    run200ms();
    expect(presence()).toBeGreaterThan(0.99);
    rerender(<Probe open={false} />);
    run200ms();
    expect(presence()).toBeLessThan(0.01);
  });

  it("opens and closes instantly from the keyboard, and springs again after a press", () => {
    const raf = stubRaf();
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    const { rerender } = render(<Probe open />);
    expect(screen.getByTestId("surface").style.getPropertyValue("--presence")).toBe("1");

    fireEvent.keyDown(document.body, { key: "Escape" });
    rerender(<Probe open={false} />);
    expect(screen.queryByTestId("surface")).not.toBeInTheDocument();

    fireEvent.pointerDown(document.body);
    rerender(<Probe open />);
    expect(screen.getByTestId("surface").style.getPropertyValue("--presence")).toBe("0");
    act(() => raf.settle());
    expect(screen.getByTestId("surface").style.getPropertyValue("--presence")).toBe("1");
  });

  it("opens and closes instantly under reduced motion", () => {
    stubRaf();
    stubMatchMedia(true);
    const { rerender } = render(<Probe open />);
    expect(screen.getByTestId("surface").style.getPropertyValue("--presence")).toBe("1");

    rerender(<Probe open={false} />);
    expect(screen.queryByTestId("surface")).not.toBeInTheDocument();
  });
});
