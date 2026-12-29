import { readFileSync } from "node:fs";
import path from "node:path";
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

// Vitest does not process CSS, so the stylesheet is read from disk.
const appCss = readFileSync(path.join(process.cwd(), "src/styles/app.css"), "utf-8");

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
    const flips = container.querySelector("svg")?.classList.contains("glyph-mirrored");
    expect(flips).toBe(DIRECTIONAL.includes(name));
  });

  // It follows the direction of the text around the icon, not of the interface.
  it("flips by the direction of the text the icon sits in", () => {
    expect(appCss).toMatch(/\.glyph-mirrored:dir\(rtl\)\s*\{\s*scale: -1 1;/);
    expect(appCss).not.toMatch(/\[dir="rtl"\] \.glyph-mirrored/);
  });

  // Mirrored, the chevron points left, so its quarter turn has to run the other way to point down.
  it("turns an expanded chevron down from either direction", () => {
    const Chevron = modules["./ChevronRightIcon.tsx"].ChevronRightIcon as FC<{ expanded: boolean }>;
    const { container } = render(createElement(Chevron, { expanded: true }));
    const classes = container.querySelector("svg")?.classList;
    expect(classes?.contains("glyph-mirrored")).toBe(true);
    expect(classes?.contains("rotate-90")).toBe(true);
    expect(appCss).toMatch(/\.glyph-mirrored\.rotate-90:dir\(rtl\)\s*\{\s*rotate: -90deg;/);
  });

  // The lightbox's arrows stand for the Left and Right keys in every locale.
  it("leaves a chevron as drawn where its caller says so", () => {
    const Chevron = modules["./ChevronLeftIcon.tsx"].ChevronLeftIcon as FC<{ mirrored: boolean }>;
    const { container } = render(createElement(Chevron, { mirrored: false }));
    expect(container.querySelector("svg")?.classList.contains("glyph-mirrored")).toBe(false);
  });
});
