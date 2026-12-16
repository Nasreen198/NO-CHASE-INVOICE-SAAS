import { describe, expect, it } from "vitest";
import { formatMoney, toDecimal } from "./money";

describe("money display (exact, own currency)", () => {
  it("converts minor units by exponent without floats", () => {
    expect(toDecimal("300000", 2)).toBe("3000.00");
    expect(toDecimal("125000", 0)).toBe("125000");
    expect(toDecimal("5", 3)).toBe("0.005");
    expect(toDecimal("-10000", 2)).toBe("-100.00");
    expect(toDecimal("9007199254740993", 2)).toBe("90071992547409.93");
  });
  it("formats with the currency's own decimals and keeps big values exact", () => {
    expect(formatMoney("300000", "USD", 2, "en-US")).toMatch(/3,000\.00/);
    expect(formatMoney("125000", "JPY", 0, "en-US")).toMatch(/125,000/);
    expect(formatMoney("125000", "JPY", 0, "en-US")).not.toMatch(/\./);
    expect(formatMoney("12345", "KWD", 3, "en-US")).toMatch(/12\.345/);
    expect(formatMoney("9007199254740993", "USD", 2, "en-US")).toMatch(/90,071,992,547,409\.93/);
  });
});

describe("pgTime", async () => {
  const { pgTime } = await import("./api");
  it("reads a date on its own, and a Postgres time", () => {
    expect(pgTime("2026-11-30").toISOString()).toBe("2026-11-30T12:00:00.000Z"); // was "Invalid Date" on Priority and Approvals
    expect(pgTime("2026-11-27 01:30:04.12+00").toISOString()).toBe("2026-11-27T01:30:04.120Z");
  });
});
