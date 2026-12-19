// Parse the way a browser would (it strips tabs and newlines, and treats `\` as `/`), then keep only same-origin paths.
export function safeNext(raw: unknown): string {
  const base = "http://same-origin.invalid";
  try {
    const url = new URL(String(raw ?? "/"), base);
    return url.origin === base ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}
