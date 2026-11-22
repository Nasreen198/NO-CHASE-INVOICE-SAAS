import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Pill } from "./ui";

describe("status pills (REQ-UI-002)", () => {
  it("always carry a text label, not colour alone", () => {
    render(<><Pill tone="accent">Overdue</Pill><Pill tone="warn">On hold</Pill><Pill tone="ok">Paid</Pill></>);
    for (const label of ["Overdue", "On hold", "Paid"]) {
      expect(screen.getByText(label)).toBeVisible();
    }
  });
});
