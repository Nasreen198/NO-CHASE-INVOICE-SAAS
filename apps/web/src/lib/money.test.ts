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

describe("Open in Gmail link (D43, M7 gap #3)", async () => {
  const { gmailSearchUrl } = await import("./api");
  it("opens the business mailbox (reply-to) when known, else the first account", () => {
    const withBox = gmailSearchUrl("ap@acme.example.com", ["NC-1"], "accounts@orbit.example.com")!;
    expect(withBox.startsWith("https://mail.google.com/mail/?authuser=accounts%40orbit.example.com#search/")).toBe(true);
    expect(decodeURIComponent(withBox.split("#search/")[1]!)).toBe('{from:ap@acme.example.com to:ap@acme.example.com "NC-1"}');
    expect(gmailSearchUrl("ap@acme.example.com", [], null)).toMatch(/^https:\/\/mail\.google\.com\/mail\/u\/0\/#search\//);
    expect(gmailSearchUrl(null, [])).toBeNull();
  });
});
