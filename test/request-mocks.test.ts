import { vi } from "vitest";

/** The cookies lib/ code sees when a test calls it directly, outside an HTTP request. */
export const cookieJar = new Map<string, string>();

// lib/auth reads and writes cookies through lib/request-context, which only works inside a request. Tests that
// call lib functions directly get this jar instead; requests sent to the Express app (supertest) still get the
// real per-request cookies.
vi.mock("@/lib/request-context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/request-context")>();
  const jar = {
    get: (name: string) => cookieJar.get(name),
    set: (name: string, value: string) => void cookieJar.set(name, value),
    delete: (name: string) => void cookieJar.delete(name),
  };
  const cookies = () => {
    try {
      return actual.cookies();
    } catch {
      return jar; // not inside a request
    }
  };
  return { ...actual, cookies };
});
