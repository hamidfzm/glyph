import { render } from "@testing-library/react";
import { createElement, type FC } from "react";
import { describe, expect, it } from "vitest";

const modules = import.meta.glob<Record<string, FC>>("./*Icon.tsx", { eager: true });
const icons = Object.entries(modules).map(([file, module]) => {
  const name = file.slice("./".length, -".tsx".length);
  return [name, module[name]] as const;
});

describe("icons", () => {
  it("finds the icon files", () => {
    expect(icons.length).toBeGreaterThan(30);
  });

  it.each(icons)(
    "%s is drawn on the shared grid and stroke, hidden from readers",
    (_name, Icon) => {
      const { container } = render(createElement(Icon));
      const svgs = container.querySelectorAll("svg");
      expect(svgs).toHaveLength(1);
      expect(svgs[0].getAttribute("viewBox")).toBe("0 0 24 24");
      expect(svgs[0].getAttribute("stroke-width")).toBe("2");
      expect(svgs[0].getAttribute("aria-hidden")).toBe("true");
      expect(container.querySelector("svg [stroke-width]")).toBeNull();
    },
  );
});

// A drawing that points along the line or has a leading side.
const DIRECTIONAL = [
  "ChevronLeftIcon",
  "ChevronRightIcon",
  "ExternalLinkIcon",
  "MoveIcon",
  "OutlineIcon",
  "RevealIcon",
  "SidebarIcon",
];

describe("icons in a right-to-left locale", () => {
  it.each(icons)("%s flips only if it points along the line", (name, Icon) => {
    const { container } = render(createElement(Icon));
    const flips = container.querySelector("svg")?.classList.contains("rtl:-scale-x-100");
    expect(flips).toBe(DIRECTIONAL.includes(name));
  });

  // Mirrored, the chevron points left, so its quarter turn has to run the other way to point down.
  it("turns an expanded chevron down from either direction", () => {
    const Chevron = modules["./ChevronRightIcon.tsx"].ChevronRightIcon as FC<{ expanded: boolean }>;
    const { container } = render(createElement(Chevron, { expanded: true }));
    const classes = container.querySelector("svg")?.classList;
    expect(classes?.contains("rotate-90")).toBe(true);
    expect(classes?.contains("rtl:-rotate-90")).toBe(true);
  });
});
