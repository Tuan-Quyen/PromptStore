import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Card } from "./card";

describe("Card (UIMF elevation level 2)", () => {
  it("default: level 2 surface, no hover lift", () => {
    render(<Card>body</Card>);
    const card = screen.getByText("body");
    expect(card).toHaveClass(
      "rounded-lg",
      "border",
      "bg-card",
      "shadow-xs",
      "inset-shadow-glass",
    );
    expect(card).not.toHaveAttribute("data-interactive");
    expect(card.className).not.toContain("hover:translate-y");
  });

  it("interactive: lifts by token and fades a shadow-md layer in (no animated box-shadow)", () => {
    render(<Card interactive>body</Card>);
    const card = screen.getByText("body");
    expect(card).toHaveAttribute("data-interactive", "true");
    expect(card).toHaveClass(
      "hover:translate-y-(--motion-lift)",
      "before:shadow-md",
      "before:opacity-0",
      "hover:before:opacity-100",
      "transition-transform",
      "before:transition-opacity",
    );
    expect(card.className).not.toMatch(/transition-(all|shadow)|duration-\d/);
  });
});
