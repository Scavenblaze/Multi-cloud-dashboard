import express, { type Express } from "express";
import cookieParser from "cookie-parser";
import { encodeDates } from "../lib/wire";
import { apiNotFound, errorHandler } from "./http";
import { rateLimits, sameOrigin, securityHeaders } from "./security";
import { signInGate } from "./gate";
import { apiRouter } from "./routes";

export interface AppOptions {
  /** Relaxes the Content-Security-Policy for Vite's development server. */
  dev?: boolean;
  /** Mounts whatever serves the React client (Vite in development, the built files in production). */
  serveClient?: (app: Express) => void;
}

/**
 * The Express app: security headers, rate limits, the same-origin check and the sign-in gate, then the JSON API
 * under /api. Exported without listening, so the tests drive it with supertest and Vercel runs it as a function
 * (api/index.ts). server/index.ts adds the React client and listens.
 */
export function createApp({ dev = false, serveClient }: AppOptions = {}): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("query parser", "simple");
  // Dates go out as {"$date": ...} so the client can turn them back into Dates (see lib/wire.ts).
  app.set("json replacer", encodeDates);

  app.use(securityHeaders({ dev }));
  // API answers depend on who's signed in, so none may be cached. Set first, so the early refusals below
  // (429, cross-site 403, sign-in 401) carry it too.
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.use(rateLimits);
  app.use(sameOrigin);
  app.use(cookieParser());
  app.use(signInGate);
  app.use(
    "/api",
    express.json({ limit: "100kb" }),
    express.text({ type: "application/x-www-form-urlencoded", limit: "100kb" }),
    apiRouter,
    apiNotFound,
  );
  serveClient?.(app);
  app.use(errorHandler);
  return app;
}
