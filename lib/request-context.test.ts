import { describe, expect, it, vi } from "vitest";

// test/setup mocks cookies() for lib tests; this file checks the real module.
const ctx = await vi.importActual<typeof import("./request-context")>("./request-context");

const jar = () => {
  const m = new Map<string, string>();
  return { m, store: { get: (n: string) => m.get(n), set: (n: string, v: string) => void m.set(n, v), delete: (n: string) => void m.delete(n) } };
};

describe("request context", () => {
  it("gives code inside a request that request's cookies, and refuses outside one", async () => {
    const a = jar();
    a.m.set("k", "1");
    expect(() => ctx.cookies()).toThrow("cookies() was called outside a request.");
    await ctx.runWithRequest(a.store, async () => {
      await Promise.resolve();
      expect(ctx.cookies().get("k")).toBe("1");
      ctx.cookies().set("k", "2", {});
    });
    expect(a.m.get("k")).toBe("2");
  });

  it("keeps parallel requests apart", async () => {
    const seen: string[] = [];
    const run = (id: string, wait: number) => {
      const j = jar();
      j.m.set("id", id);
      return ctx.runWithRequest(j.store, async () => {
        await new Promise((r) => setTimeout(r, wait));
        seen.push(ctx.cookies().get("id")!);
      });
    };
    await Promise.all([run("a", 20), run("b", 5)]);
    expect(seen).toEqual(["b", "a"]);
  });

  it("perRequest runs once per request, and every time outside one", async () => {
    const fn = vi.fn(async () => Math.random());
    const once = ctx.perRequest(fn);
    const [x, y] = await ctx.runWithRequest(jar().store, () => Promise.all([once(), once()]));
    expect(x).toBe(y);
    expect(fn).toHaveBeenCalledTimes(1);
    await ctx.runWithRequest(jar().store, () => once());
    expect(fn).toHaveBeenCalledTimes(2);
    await once();
    await once();
    expect(fn).toHaveBeenCalledTimes(4);
  });
});
