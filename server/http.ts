import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { AuthError } from "../lib/auth";
import { runWithRequest, type CookieStore } from "../lib/request-context";

/** An error the client should see, with its HTTP status. Anything else becomes a generic 500. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The request's cookies as lib/ expects them: reads come from cookie-parser, writes go on the response. */
function cookieStore(req: Request, res: Response): CookieStore {
  const jar = new Map(Object.entries((req.cookies ?? {}) as Record<string, string>));
  return {
    get: (name) => jar.get(name),
    set(name, value, options) {
      jar.set(name, value);
      res.cookie(name, value, options);
    },
    delete(name) {
      jar.delete(name);
      res.clearCookie(name, { path: "/" });
    },
  };
}

/**
 * Wraps an async route handler so lib/ code inside it can use the request's cookies and per-request caches.
 * The context is entered here, at the handler, rather than in a global middleware: body parsers resume the
 * middleware chain from stream callbacks, which would drop an AsyncLocalStorage context set earlier.
 */
export function route(handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) =>
    runWithRequest(cookieStore(req, res), () => handler(req, res)).catch(next);
}

export interface Fields {
  get(name: string): string | null;
}

/**
 * The submitted fields, whether the client sent a URL-encoded form (what the React forms send) or JSON (handy
 * with curl). JSON values become the text a form would send: `true` is a ticked checkbox ("on"), `false` an
 * unticked one (absent), and a list is comma-separated, e.g. `"recipients": ["a@x.io", "b@x.io"]`.
 */
export function fields(req: Request): Fields {
  if (typeof req.body === "string") return new URLSearchParams(req.body);
  const params = new URLSearchParams();
  if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) {
    for (const [k, v] of Object.entries(req.body as Record<string, unknown>)) {
      if (v === null || v === undefined) continue;
      if (typeof v === "boolean") {
        if (v) params.append(k, "on"); // matches an HTML checkbox: present when ticked, absent when not
      } else params.append(k, Array.isArray(v) ? v.map(String).join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v));
    }
  }
  return params;
}

export const text = (f: Fields, name: string) => f.get(name) ?? "";

/** Unknown /api paths answer JSON, never the SPA's HTML. */
export const apiNotFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: "Not found." });
};

/** Turns thrown errors into `{ error }` JSON. Unexpected ones are logged and hidden from the client. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError || err instanceof AuthError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const type = (err as { type?: string }).type;
  if (type === "entity.too.large") {
    res.status(413).json({ error: "That request is too large." });
    return;
  }
  if (type === "entity.parse.failed" || type === "encoding.unsupported" || type === "charset.unsupported") {
    res.status(400).json({ error: "The request body couldn't be read." });
    return;
  }
  console.error("[api]", err);
  res.status(500).json({ error: "Something went wrong. See the server logs." });
};
