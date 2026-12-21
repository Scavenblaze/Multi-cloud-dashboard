import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { THEME_KEY } from "./theme";

// The script index.html loads in <head>, exactly as the browser gets it.
const THEME_SCRIPT = readFileSync(path.join(__dirname, "../public/theme.js"), "utf8");

// Runs it against a stand-in browser.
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

describe("public/theme.js", () => {
  it("reads the same storage key the theme picker writes", () => {
    expect(THEME_SCRIPT).toContain(`localStorage.getItem("${THEME_KEY}")`);
  });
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
