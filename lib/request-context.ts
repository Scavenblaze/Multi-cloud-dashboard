import { AsyncLocalStorage } from "node:async_hooks";

interface CookieOptions {
  httpOnly?: boolean;
  sameSite?: "lax" | "strict" | "none";
  secure?: boolean;
  path?: string;
  expires?: Date;
}

/** The cookies of the request being handled. Writes are visible to later reads in the same request. */
export interface CookieStore {
  get(name: string): string | undefined;
  set(name: string, value: string, options: CookieOptions): void;
  delete(name: string): void;
}

interface RequestContext {
  cookies: CookieStore;
  memo: Map<unknown, Promise<unknown>>;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** Runs `fn` as one request: lib code inside it reads and writes `cookies` and shares {@link perRequest} results. */
export function runWithRequest<T>(cookies: CookieStore, fn: () => T): T {
  return storage.run({ cookies, memo: new Map() }, fn);
}

/** The current request's cookies. Every Express route handler sets them up (`route()` in server/http.ts). */
export function cookies(): CookieStore {
  const ctx = storage.getStore();
  if (!ctx) throw new Error("cookies() was called outside a request.");
  return ctx.cookies;
}

/**
 * Wraps a no-argument async function so it runs at most once per request; later calls in the same request get the
 * same promise. Outside a request (scripts, background jobs) it simply runs every time.
 */
export function perRequest<T>(fn: () => Promise<T>): () => Promise<T> {
  return () => {
    const ctx = storage.getStore();
    if (!ctx) return fn();
    let hit = ctx.memo.get(fn) as Promise<T> | undefined;
    if (!hit) {
      hit = fn();
      ctx.memo.set(fn, hit);
    }
    return hit;
  };
}
