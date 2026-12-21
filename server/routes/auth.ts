import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { checkPassword, createFirstAdmin, endSession, normalizeEmail, signIn } from "../../lib/auth";
import { safeNext } from "../../lib/nav";
import { authStatusView } from "../views";
import { fields, HttpError, route, text } from "../http";

export const authRouter = Router();

/** What the sign-in page needs: whether to show sign-in or first-admin setup, or why neither works yet. */
authRouter.get(
  "/status",
  route(async (_req, res) => {
    res.json(await authStatusView());
  }),
);

/** Signs in and answers with where to go next (a same-site path; anything else becomes "/"). */
authRouter.post(
  "/login",
  route(async (req, res) => {
    const f = fields(req);
    const error = await signIn(f.get("email"), text(f, "password"));
    if (error) throw new HttpError(401, error);
    res.json({ redirect: safeNext(f.get("next")) });
  }),
);

authRouter.post(
  "/logout",
  route(async (_req, res) => {
    await endSession();
    res.json({ redirect: "/" });
  }),
);

function setupCodeMatches(given: string) {
  const expected = process.env.SETUP_CODE ?? "";
  if (!expected) return process.env.NODE_ENV !== "production";
  const a = Buffer.from(given.trim());
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Creates the first admin (the owner) and signs them in. Needs SETUP_CODE in production; refused once anyone exists. */
authRouter.post(
  "/setup",
  route(async (req, res) => {
    if (process.env.NODE_ENV === "production" && !process.env.SETUP_CODE) {
      throw new HttpError(503, "Set SETUP_CODE in the Vercel project first, then redeploy.");
    }
    const f = fields(req);
    if (!setupCodeMatches(text(f, "code"))) throw new HttpError(403, "That setup code is wrong.");
    const email = normalizeEmail(f.get("email"));
    const name = text(f, "name").trim().slice(0, 80);
    const password = text(f, "password");
    if (!email) throw new HttpError(400, "Enter a valid email address.");
    if (!name) throw new HttpError(400, "Enter your name.");
    const weak = checkPassword(password);
    if (weak) throw new HttpError(400, weak);
    await createFirstAdmin({ email, name, password });
    res.status(201).json({ redirect: "/settings" });
  }),
);
