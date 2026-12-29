import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureException } from "@/lib/telemetry";
import { ErrorBoundary } from "./ErrorBoundary";

vi.mock("@/lib/telemetry", () => ({ captureException: vi.fn() }));

function Bomb(): never {
  throw new Error("render exploded");
}

describe("ErrorBoundary", () => {
  beforeEach(() => {
    // React logs caught render errors to console.error; keep test output clean.
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders its children when nothing throws", () => {
    render(
      <ErrorBoundary fallback={<div>fallback</div>}>
        <div>content</div>
      </ErrorBoundary>,
    );
    expect(screen.getByText("content")).toBeInTheDocument();
    expect(screen.queryByText("fallback")).not.toBeInTheDocument();
  });

  it("renders the fallback and reports the error when a child throws", () => {
    render(
      <ErrorBoundary fallback={<div>fallback</div>}>
        <Bomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText("fallback")).toBeInTheDocument();
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: "render exploded" }),
      expect.objectContaining({
        contexts: expect.objectContaining({ react: expect.anything() }),
      }),
    );
  });

  it("keeps the fallback while the reset keys stand, and tries again when one changes", () => {
    const boundary = (text: string, child: ReactNode) => (
      <ErrorBoundary fallback={<div>fallback</div>} resetKeys={["tab", text]}>
        {child}
      </ErrorBoundary>
    );
    const { rerender } = render(boundary("a", <Bomb />));

    rerender(boundary("a", <div>content</div>));
    expect(screen.getByText("fallback")).toBeInTheDocument();

    rerender(boundary("b", <div>content</div>));
    expect(screen.getByText("content")).toBeInTheDocument();
    expect(screen.queryByText("fallback")).not.toBeInTheDocument();

    rerender(boundary("c", <Bomb />));
    expect(screen.getByText("fallback")).toBeInTheDocument();
  });

  it("reports an error that keeps coming back once, and tells its owner each time", () => {
    vi.mocked(captureException).mockClear();
    const onError = vi.fn();
    const boundary = (text: string) => (
      <ErrorBoundary fallback={<div>fallback</div>} resetKeys={[text]} onError={onError}>
        <Bomb />
      </ErrorBoundary>
    );
    const { rerender } = render(boundary("a"));
    rerender(boundary("ab"));
    rerender(boundary("abc"));
    expect(screen.getByText("fallback")).toBeInTheDocument();
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(3);
  });

  it("reports an error again when the children rendered in between", () => {
    vi.mocked(captureException).mockClear();
    const boundary = (key: string, child: ReactNode) => (
      <ErrorBoundary fallback={null} resetKeys={[key]}>
        {child}
      </ErrorBoundary>
    );
    const { rerender } = render(boundary("a", <Bomb />));
    rerender(boundary("b", <div>content</div>));
    rerender(boundary("c", <Bomb />));
    expect(captureException).toHaveBeenCalledTimes(2);
  });

  it("does not remount healthy children when a reset key changes", () => {
    const boundary = (key: string) => (
      <ErrorBoundary fallback={null} resetKeys={[key]}>
        <input aria-label="field" />
      </ErrorBoundary>
    );
    const { rerender } = render(boundary("a"));
    const field = screen.getByLabelText("field");
    rerender(boundary("b"));
    expect(screen.getByLabelText("field")).toBe(field);
  });
});
