import { describe, expect, it } from "vitest";
import { longDate, money, pct, shortDate, signedPct } from "./format";

describe("money", () => {
  it("formats as INR with the rupee symbol", () => {
    expect(money(1500)).toContain("₹");
    expect(money(1500)).toContain("1,500");
  });
  it("shows no fraction for larger whole amounts", () => {
    expect(money(1500)).not.toContain(".00");
  });
  it("shows paise for amounts under 100 or when asked", () => {
    expect(money(50)).toContain("50.00");
    expect(money(12.5, { paise: true })).toContain("12.50");
  });
  it("uses a compact form above 1000 and a plain form below it", () => {
    expect(money(1234, { compact: true })).toContain("1.2");
    expect(money(500, { compact: true })).toContain("500");
  });
});

describe("pct / signedPct", () => {
  it("formats a ratio as a percentage", () => {
    expect(pct(0.1)).toBe("10%");
    expect(pct(0.1234, 1)).toBe("12.3%");
  });
  it("signs the percentage, using a real minus for negatives", () => {
    expect(signedPct(0.05)).toBe("+5%");
    expect(signedPct(-0.05)).toBe("−5%");
  });
});

describe("shortDate / longDate", () => {
  const d = new Date(Date.UTC(2025, 0, 5));
  it("renders the UTC day, accepting a Date or an ISO string", () => {
    expect(shortDate(d)).toContain("Jan");
    expect(shortDate(d)).toContain("5");
    expect(shortDate("2025-01-05")).toContain("Jan");
  });
  it("includes the year in the long form", () => {
    expect(longDate(d)).toContain("Jan");
    expect(longDate(d)).toContain("2025");
  });
});
