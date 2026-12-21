import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { collections, isDbConfigured } from "./mongodb";
import { decodeSession, encodeSession, SESSION_COOKIE, SESSION_DAYS } from "./session";
import { isEmail } from "./settings";
import { cookies, perRequest } from "./request-context";
import type { Role, UserDoc } from "./types";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const MAX_FAILURES = 8;
const LOCK_MINUTES = 15;

export interface CurrentUser {
  email: string;
  name: string;
  role: Role;
}

/** A refusal to show the person, with the HTTP status the API answers it with (400 unless said otherwise). */
export class AuthError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

async function verifyPassword(password: string, stored: string) {
  const [, salt, hash] = stored.split("$");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await scrypt(password, Buffer.from(salt, "base64url"), expected.length);
  return timingSafeEqual(expected, actual);
}

export function normalizeEmail(raw: unknown) {
  const email = String(raw ?? "").trim().toLowerCase();
  return isEmail(email) ? email : null;
}

export function checkPassword(pw: string) {
  if (pw.length < 10) return "Passwords need at least 10 characters.";
  if (pw.length > 200) return "That password is too long.";
  return null;
}

/** The signed-in user for this request (null if none), validating the cookie's session version.
 *  Looked up at most once per request, however many handlers ask (see lib/request-context.ts). */
export const getCurrentUser = perRequest(async (): Promise<CurrentUser | null> => {
  if (!isDbConfigured()) return null;
  const session = decodeSession(cookies().get(SESSION_COOKIE));
  if (!session) return null;
  const { users } = await collections();
  const u = await users.findOne({ _id: session.sub });
  if (!u || u.sessionVersion !== session.sv) return null;
  return { email: u._id, name: u.name, role: u.role };
});

export async function requireAdmin() {
  const u = await getCurrentUser();
  if (!u) throw new AuthError("Sign in as an admin to do that.", 401);
  if (u.role !== "admin") throw new AuthError("Only admins can do that.", 403);
  return u;
}

export async function requireUser() {
  const u = await getCurrentUser();
  if (!u) throw new AuthError("Sign in first.", 401);
  return u;
}

async function startSession(u: UserDoc) {
  const exp = Date.now() + SESSION_DAYS * 86_400_000;
  cookies().set(SESSION_COOKIE, encodeSession({ sub: u._id, sv: u.sessionVersion, exp }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(exp),
  });
}

export async function endSession() {
  cookies().delete(SESSION_COOKIE);
}

export async function countUsers() {
  const { users } = await collections();
  return users.countDocuments();
}

const lockedMessage = (until: Date | null | undefined) =>
  `Too many failed attempts. Try again ${until ? `after ${until.toISOString().slice(11, 16)} UTC` : `in ${LOCK_MINUTES} minutes`}.`;

// Each guess claims an attempt atomically before the password is checked, so parallel requests can't
// get more than MAX_FAILURES guesses in before the account locks.
async function tryPassword(email: string, password: string): Promise<"ok" | "wrong" | "locked"> {
  const { users } = await collections();
  const claimed = await users.findOneAndUpdate(
    { _id: email, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: new Date() } }] },
    { $inc: { failedLogins: 1 } },
    { returnDocument: "after" },
  );
  if (!claimed) return "locked";
  const lock = () =>
    users.updateOne({ _id: email }, { $set: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } });
  if (claimed.failedLogins > MAX_FAILURES) {
    await lock();
    return "locked";
  }
  if (await verifyPassword(password, claimed.passwordHash)) {
    await users.updateOne({ _id: email }, { $set: { failedLogins: 0, lockedUntil: null } });
    return "ok";
  }
  if (claimed.failedLogins >= MAX_FAILURES) await lock();
  return "wrong";
}

/**
 * Verify credentials and start a session, or return a user-facing error string. Honours the lockout,
 * and hashes a password even when the email is unknown so response timing doesn't reveal which emails
 * exist. Returns null on success.
 */
export async function signIn(emailRaw: unknown, password: string): Promise<string | null> {
  const email = normalizeEmail(emailRaw);
  const { users } = await collections();
  const u = email ? await users.findOne({ _id: email }) : null;
  if (!u) {
    await hashPassword(password);
    return "Wrong email or password.";
  }
  if (u.lockedUntil && u.lockedUntil > new Date()) return lockedMessage(u.lockedUntil);
  const result = await tryPassword(u._id, password);
  if (result === "locked") return lockedMessage(null);
  if (result === "wrong") return "Wrong email or password.";
  await users.updateOne({ _id: u._id }, { $set: { lastLoginAt: new Date() } });
  await startSession(u);
  return null;
}

export async function createUser(input: { email: string; name: string; role: Role; password: string; firstAdmin?: true }) {
  const { users } = await collections();
  const doc: UserDoc = {
    _id: input.email,
    name: input.name,
    role: input.role,
    passwordHash: await hashPassword(input.password),
    // random, so a removed account that is added again doesn't revive its old sessions
    sessionVersion: randomInt(1, 2 ** 31),
    failedLogins: 0,
    lockedUntil: null,
    createdAt: new Date(),
    lastLoginAt: null,
    ...(input.firstAdmin ? { firstAdmin: true as const } : {}),
  };
  try {
    await users.insertOne(doc);
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new AuthError(input.firstAdmin ? "An admin account already exists. Sign in instead." : "There's already an account with that email.", 409);
    }
    throw err;
  }
  return doc;
}

export async function createFirstAdmin(input: { email: string; name: string; password: string }) {
  if ((await countUsers()) > 0) throw new AuthError("An admin account already exists. Sign in instead.", 409);
  const doc = await createUser({ ...input, role: "admin", firstAdmin: true });
  await startSession(doc);
}

export async function listUsers() {
  const { users } = await collections();
  return users.find({}, { projection: { passwordHash: 0 } }).sort({ role: 1, createdAt: 1 }).toArray();
}

async function adminCountExcluding(email: string) {
  const { users } = await collections();
  return users.countDocuments({ role: "admin", _id: { $ne: email } });
}

/** The owner: the account the app was set up with (or the one `npm run reset-admin` last restored). Databases
 *  where no account carries the mark fall back to the oldest admin. */
export async function getOwnerEmail(): Promise<string | null> {
  const { users } = await collections();
  const opts = { sort: { createdAt: 1 }, projection: { _id: 1 } } as const;
  const u = (await users.findOne({ firstAdmin: true, role: "admin" }, opts)) ?? (await users.findOne({ role: "admin" }, opts));
  return u?._id ?? null;
}

export type AccountChange = { kind: "add"; role: Role } | { kind: "role"; role: Role } | { kind: "password" } | { kind: "remove" };

/** Who may change which account, so one admin can't lock out the others: admins look after regular users, only the
 *  owner adds, promotes, demotes, resets or removes admins, and nobody changes the owner from the Accounts list
 *  (the owner changes their own password under Your account). */
export async function assertMayChange(actorEmail: string, targetEmail: string, change: AccountChange) {
  const owner = await getOwnerEmail();
  const actorIsOwner = owner !== null && actorEmail === owner;
  if (change.kind !== "add") {
    if (targetEmail === owner) throw new AuthError("Nobody can change the owner's account here. The owner changes their own password under Your account.", 403);
    const { users } = await collections();
    const target = await users.findOne({ _id: targetEmail }, { projection: { role: 1 } });
    if (!target) throw new AuthError("No such account.", 404);
    if (target.role === "admin" && !actorIsOwner) throw new AuthError("Only the owner can change admin accounts.", 403);
  }
  if ((change.kind === "add" || change.kind === "role") && change.role === "admin" && !actorIsOwner) {
    throw new AuthError("Only the owner can make someone an admin.", 403);
  }
}

export async function setRole(email: string, role: Role) {
  if (role === "user" && (await adminCountExcluding(email)) === 0) throw new AuthError("There has to be at least one admin.", 409);
  const { users } = await collections();
  await users.updateOne({ _id: email }, { $set: { role } });
}

export async function setPassword(email: string, password: string, keepSession = false) {
  const { users } = await collections();
  const u = await users.findOneAndUpdate(
    { _id: email },
    { $set: { passwordHash: await hashPassword(password), failedLogins: 0, lockedUntil: null }, $inc: { sessionVersion: 1 } },
    { returnDocument: "after" },
  );
  if (!u) throw new AuthError("No such account.", 404);
  if (keepSession) await startSession(u);
}

export async function changeOwnPassword(email: string, current: string, next: string) {
  const result = await tryPassword(email, current);
  if (result === "locked") throw new AuthError(lockedMessage(null), 429);
  if (result === "wrong") throw new AuthError("Your current password is wrong.");
  await setPassword(email, next, true);
}

// For `npm run reset-admin`: regains admin access when you're locked out. Sets a new password, clears any lock,
// makes the account an admin and the owner and signs it out everywhere, or re-creates it if it was deleted.
export async function restoreAdmin(emailRaw: string, password: string): Promise<"reset" | "created"> {
  const email = normalizeEmail(emailRaw);
  if (!email) throw new AuthError("Enter a valid email address.");
  const weak = checkPassword(password);
  if (weak) throw new AuthError(weak);
  const { users } = await collections();
  const exists = await users.findOne({ _id: email }, { projection: { _id: 1 } });
  await users.updateMany({ firstAdmin: true, _id: { $ne: email } }, { $unset: { firstAdmin: "" } });
  if (!exists) {
    await createUser({ email, name: "Admin", role: "admin", password, firstAdmin: true });
    return "created";
  }
  await setPassword(email, password);
  await users.updateOne({ _id: email }, { $set: { role: "admin", firstAdmin: true } });
  return "reset";
}

export async function deleteUser(email: string) {
  const { users } = await collections();
  const u = await users.findOne({ _id: email });
  if (!u) return;
  if (u.role === "admin" && (await adminCountExcluding(email)) === 0) throw new AuthError("You can't remove the last admin.", 409);
  await users.deleteOne({ _id: email });
}
