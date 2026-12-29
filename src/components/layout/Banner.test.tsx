import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Banner } from "./Banner";

function renderBanner(isWarning?: boolean) {
  const onDismiss = vi.fn();
  const { container } = render(
    <Banner
      icon={<svg data-testid="icon" />}
      actions={<button type="button">Act</button>}
      dismissLabel="Dismiss"
      onDismiss={onDismiss}
      isWarning={isWarning}
    >
      Something to know
    </Banner>,
  );
  return { banner: container.firstElementChild as HTMLElement, onDismiss };
}

describe("Banner", () => {
  it("lays out icon, message, actions, then the close button", () => {
    const { banner, onDismiss } = renderBanner();
    expect(banner).toContainElement(screen.getByTestId("icon"));
    expect(banner).toHaveTextContent("Something to knowAct");
    const buttons = screen.getAllByRole("button");
    expect(buttons[0]).toHaveTextContent("Act");
    expect(buttons[1]).toHaveAccessibleName("Dismiss");
    expect(buttons[1]).toHaveAttribute("data-tip", "Dismiss");
    fireEvent.click(buttons[1]);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("announces a warning, and only a warning", () => {
    expect(renderBanner().banner).not.toHaveAttribute("role");
    const { banner } = renderBanner(true);
    expect(banner).toHaveAttribute("role", "status");
    expect(banner).toHaveAttribute("data-warning", "true");
  });
});
