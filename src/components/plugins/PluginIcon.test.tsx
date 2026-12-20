import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PluginIcon } from "./PluginIcon";

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle r="1"/></svg>';

describe("PluginIcon", () => {
  it("carries the markup as a mask image, never as elements of the page", () => {
    const { container } = render(<PluginIcon svg={SVG} />);
    const icon = container.querySelector<HTMLElement>("[data-plugin-icon]");
    expect(icon?.style.getPropertyValue("--plugin-icon")).toBe(
      `url("data:image/svg+xml,${encodeURIComponent(SVG)}")`,
    );
    expect(icon?.childElementCount).toBe(0);
    expect(container.querySelector("svg, script")).toBeNull();
  });

  it("is hidden from assistive technology and takes extra classes", () => {
    const { container } = render(<PluginIcon svg={SVG} className="opacity-70" />);
    const icon = container.querySelector("[data-plugin-icon]");
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.classList.contains("opacity-70")).toBe(true);
  });
});
