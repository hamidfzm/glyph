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
