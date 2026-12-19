import { afterEach, describe, expect, it, vi } from "vitest";
import { CURRENCY, inrRate } from "./currency";

afterEach(() => vi.unstubAllEnvs());

describe("inrRate", () => {
  it("is 1 for rupees", () => {
    expect(CURRENCY).toBe("INR");
    expect(inrRate("INR", 88)).toBe(1);
    expect(inrRate(" inr ", 88)).toBe(1);
  });
  it("uses the given rate for dollars, including a blank currency", () => {
    expect(inrRate("USD", 88)).toBe(88);
    expect(inrRate("usd", 90.5)).toBe(90.5);
    expect(inrRate("", 88)).toBe(88);
  });
  it("reads other currencies from <CODE>_INR_RATE", () => {
    vi.stubEnv("EUR_INR_RATE", "95.2");
    expect(inrRate("eur", 88)).toBe(95.2);
  });
  it("has no rate for an unknown currency or a bad value", () => {
    expect(inrRate("JPY", 88)).toBeNull();
    vi.stubEnv("GBP_INR_RATE", "abc");
    expect(inrRate("GBP", 88)).toBeNull();
    vi.stubEnv("GBP_INR_RATE", "-3");
    expect(inrRate("GBP", 88)).toBeNull();
    expect(inrRate("USD", 0)).toBeNull();
  });
});
