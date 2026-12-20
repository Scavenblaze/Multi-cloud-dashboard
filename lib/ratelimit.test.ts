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

  it("clears out expired counters past 10,000 keys without forgetting live ones", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    expect(rateLimit("live", 1, 60_000).ok).toBe(true);
    for (let i = 0; i < 10_001; i++) rateLimit(`old-${i}`, 1, 1000);
    vi.advanceTimersByTime(1001);
    // This call sweeps: the expired "old-" counters go, the still-running "live" window stays.
    expect(rateLimit("trigger", 1, 1000).ok).toBe(true);
    expect(rateLimit("live", 1, 60_000)).toEqual({ ok: false, retryAfter: 59 });
    expect(rateLimit("old-0", 1, 1000).ok).toBe(true);
  });
});
