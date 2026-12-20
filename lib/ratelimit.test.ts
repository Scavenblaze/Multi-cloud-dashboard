import { afterEach, describe, expect, it, vi } from "vitest";
import { __resetRateLimit, rateLimit } from "./ratelimit";

afterEach(() => {
  __resetRateLimit();
  vi.useRealTimers();
});

describe("rateLimit", () => {
  it("allows up to the limit, then blocks with a positive retry-after", () => {
    for (let i = 0; i < 3; i++) expect(rateLimit("k", 3, 1000).ok).toBe(true);
    const blocked = rateLimit("k", 3, 1000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfter).toBeGreaterThan(0);
  });

  it("keeps separate counters per key", () => {
    expect(rateLimit("a", 1, 1000).ok).toBe(true);
    expect(rateLimit("a", 1, 1000).ok).toBe(false);
    expect(rateLimit("b", 1, 1000).ok).toBe(true);
  });

  it("resets once the window elapses", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    expect(rateLimit("w", 1, 1000).ok).toBe(true);
    expect(rateLimit("w", 1, 1000).ok).toBe(false);
    vi.advanceTimersByTime(1001);
    expect(rateLimit("w", 1, 1000).ok).toBe(true);
  });
});
