import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "cc_session";
export const SESSION_DAYS = 7;

export interface Session {
  sub: string;
  sv: number;
  exp: number;
}

export function authSecret(): string | null {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 16) return s;
  return process.env.NODE_ENV === "production" ? null : "dev-only-auth-secret-change-me";
}

const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("base64url");

export function encodeSession(session: Session): string {
  const secret = authSecret();
  if (!secret) throw new Error("AUTH_SECRET is not set.");
  const body = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

export function decodeSession(token: string | undefined | null): Session | null {
  const secret = authSecret();
  if (!token || !secret) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString()) as Session;
    return typeof s.sub === "string" && typeof s.sv === "number" && s.exp > Date.now() ? s : null;
  } catch {
    return null;
  }
}
