import { redirect } from "react-router";
import { decodeDates } from "@/lib/wire";

/** An error answer from the API, with its HTTP status. */
class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Where the sign-in gate sends you: the sign-in page, remembering the page you wanted. */
export const loginPath = (from: string) => (from === "/" ? "/login" : `/login?next=${encodeURIComponent(from)}`);

async function parse(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try {
    return text ? (JSON.parse(text, decodeDates) as Record<string, unknown>) : {};
  } catch {
    return { error: res.ok ? "The server sent something unexpected." : `The server answered ${res.status}.` };
  }
}

/**
 * Loads a page's data for a route loader. When sign-in is required and you aren't signed in, the API answers 401
 * and this sends you to the sign-in page instead (a thrown redirect, which React Router follows).
 */
export async function load<T>(path: string, request: Request): Promise<T> {
  const res = await fetch(path, { signal: request.signal, headers: { Accept: "application/json" } });
  const body = await parse(res);
  if (res.status === 401) {
    const url = new URL(request.url);
    throw redirect(loginPath(url.pathname + url.search));
  }
  if (!res.ok) throw new ApiError(res.status, String(body.error ?? res.statusText));
  return body as T;
}

export type Result = { ok?: string | boolean; error?: string; redirect?: string; [key: string]: unknown };

/** Sends a change to the API. Fields go as a URL-encoded form, like a classic form post. Never throws. */
export async function send(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, form?: FormData | Record<string, string>): Promise<Result & { status: number }> {
  let body: URLSearchParams | undefined;
  if (form instanceof FormData) {
    body = new URLSearchParams();
    for (const [k, v] of form) if (typeof v === "string") body.append(k, v);
  } else if (form) body = new URLSearchParams(form);
  try {
    const res = await fetch(path, { method, body, headers: { Accept: "application/json" } });
    return { ...(await parse(res)), status: res.status };
  } catch {
    return { error: "Couldn't reach the server. Check your connection and try again.", status: 0 };
  }
}
