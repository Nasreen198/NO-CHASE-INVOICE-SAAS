/** V9-W6: the form's live totals use the same maths as the API (same cases as apps/api/test/m9.test.ts). */
import { describe, expect, it } from "vitest";
import { lineTotal, minorToInput, priceMinor, quantityMilli, rateHundredths, taxOf, trimQty } from "./invoiceMath";

describe("invoiceMath matches the API", () => {
  it("parses like the API", () => {
    expect(quantityMilli("2.5")).toBe(2500n);
    expect(quantityMilli("0")).toBeNull();
    expect(quantityMilli("1.2345")).toBeNull();
    expect(rateHundredths("18")).toBe(1800n);
    expect(rateHundredths("7.25")).toBe(725n);
    expect(rateHundredths("100.01")).toBeNull();
    expect(rateHundredths("")).toBe(0n);
    expect(priceMinor("0", 2)).toBe(0n);
    expect(priceMinor("12.345", 3)).toBe(12345n);
    expect(priceMinor("1.5", 0)).toBeNull();
  });
  it("rounds half up exactly like the API", () => {
    expect(lineTotal(1333n, 100n)).toBe(133n);
    expect(lineTotal(1335n, 100n)).toBe(134n);
    const lines = [lineTotal(1000n, 4_000_000n), lineTotal(5000n, 600_000n), lineTotal(2500n, 200_000n)];
    const sub = lines.reduce((a, b) => a + b, 0n);
    expect(sub).toBe(7_500_000n);
    expect(taxOf(sub, 1800n)).toBe(1_350_000n);
    expect(taxOf(1n, 1800n)).toBe(0n);
    expect(taxOf(3n, 1800n)).toBe(1n);
    // KWD 3 x 1.255 + 5% and JPY 1.5 x 1001 + 10% (as in the API tests)
    expect(lineTotal(3000n, 1255n) + taxOf(lineTotal(3000n, 1255n), 500n)).toBe(3953n);
    expect(lineTotal(1500n, 1001n)).toBe(1502n);
    expect(taxOf(1502n, 1000n)).toBe(150n);
  });
  it("formats for the inputs", () => {
    expect(minorToInput("600000", 2)).toBe("6000.00");
    expect(minorToInput("1500", 0)).toBe("1500");
    expect(trimQty("2.500")).toBe("2.5");
    expect(trimQty("10")).toBe("10"); // no trailing-zero damage on whole numbers
  });
});
