import { Router } from "express";
import {
  assertMayChange,
  changeOwnPassword,
  checkPassword,
  createUser,
  deleteUser,
  normalizeEmail,
  requireAdmin,
  requireUser,
  setPassword,
  setRole,
} from "../../lib/auth";
import { fields, HttpError, route, text } from "../http";

/**
 * Accounts, admin only. Who may change whom is decided in lib/auth (assertMayChange): admins look after regular
 * users, only the owner adds, changes or removes admins, and nobody changes the owner here.
 */
export const usersRouter = Router();

function targetEmail(raw: string) {
  const email = normalizeEmail(raw);
  if (!email) throw new HttpError(404, "No such account.");
  return email;
}

usersRouter.post(
  "/",
  route(async (req, res) => {
    const me = await requireAdmin();
    const f = fields(req);
    const email = normalizeEmail(f.get("email"));
    const name = text(f, "name").trim().slice(0, 80);
    const role = f.get("role") === "admin" ? "admin" : "user";
    const password = text(f, "password");
    if (!email) throw new HttpError(400, "Enter a valid email address.");
    if (!name) throw new HttpError(400, "Enter a name.");
    const weak = checkPassword(password);
    if (weak) throw new HttpError(400, weak);
    await assertMayChange(me.email, email, { kind: "add", role });
    await createUser({ email, name, role, password });
    res.status(201).json({ ok: `Added ${name}. Share the password with them privately.` });
  }),
);

/** Changes an account's role. */
usersRouter.patch(
  "/:email",
  route(async (req, res) => {
    const me = await requireAdmin();
    const email = targetEmail(String(req.params.email));
    const role = fields(req).get("role") === "admin" ? "admin" : "user";
    await assertMayChange(me.email, email, { kind: "role", role });
    await setRole(email, role);
    res.json({ ok: `Updated ${email}.` });
  }),
);

/** Sets a new password for someone else and signs them out everywhere. */
usersRouter.put(
  "/:email/password",
  route(async (req, res) => {
    const me = await requireAdmin();
    const email = targetEmail(String(req.params.email));
    await assertMayChange(me.email, email, { kind: "password" });
    const password = text(fields(req), "password");
    const weak = checkPassword(password);
    if (weak) throw new HttpError(400, weak);
    await setPassword(email, password);
    res.json({ ok: `New password set for ${email}. They've been signed out everywhere.` });
  }),
);

usersRouter.delete(
  "/:email",
  route(async (req, res) => {
    const me = await requireAdmin();
    const email = targetEmail(String(req.params.email));
    await assertMayChange(me.email, email, { kind: "remove" });
    await deleteUser(email);
    res.json({ ok: `Removed ${email}.` });
  }),
);

/** The signed-in person's own account. */
export const accountRouter = Router();

/** Changes your own password. Keeps this session and signs out every other one. */
accountRouter.post(
  "/password",
  route(async (req, res) => {
    const me = await requireUser();
    const f = fields(req);
    const next = text(f, "next");
    const weak = checkPassword(next);
    if (weak) throw new HttpError(400, weak);
    if (next !== text(f, "confirm")) throw new HttpError(400, "The new passwords don't match.");
    await changeOwnPassword(me.email, text(f, "current"), next);
    res.json({ ok: "Password changed. Other devices have been signed out." });
  }),
);
