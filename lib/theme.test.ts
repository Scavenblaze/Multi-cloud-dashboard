import { describe, expect, it } from "vitest";
import { THEME_KEY, THEME_SCRIPT } from "./theme";

// Runs the inline <head> script against a stand-in browser.
function run(saved: string | null, systemDark: boolean, storageThrows = false) {
  const root = { dataset: {} as Record<string, string> };
  const localStorage = {
    getItem: (k: string) => {
      if (storageThrows) throw new Error("blocked");
      return k === THEME_KEY ? saved : null;
    },
  };
  const matchMedia = (q: string) => ({ matches: q === "(prefers-color-scheme: dark)" && systemDark });
  new Function("localStorage", "matchMedia", "document", THEME_SCRIPT)(localStorage, matchMedia, { documentElement: root });
  return root.dataset.theme;
}

describe("THEME_SCRIPT", () => {
  it("applies a saved light or dark choice", () => {
    expect(run("dark", false)).toBe("dark");
    expect(run("light", true)).toBe("light");
  });
  it("follows the system setting otherwise", () => {
    expect(run(null, true)).toBe("dark");
    expect(run("system", false)).toBe("light");
    expect(run("purple", true)).toBe("dark");
  });
  it("leaves the page alone if storage is blocked", () => {
    expect(run(null, true, true)).toBeUndefined();
  });
});
