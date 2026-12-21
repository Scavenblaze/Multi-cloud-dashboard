import { defineConfig, globalIgnores } from "eslint/config";
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default defineConfig([
  globalIgnores(["dist/**", "coverage/**", "playwright-report/**", "test-results/**"]),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // The browser bundle must never pull in database or server code. Type-only imports are fine: they vanish.
    files: ["client/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/server/*", "@/lib/*", "!@/lib/labels", "!@/lib/format", "!@/lib/types", "!@/lib/dates", "!@/lib/nav", "!@/lib/theme", "!@/lib/wire", "!@/lib/fixes"],
              allowTypeImports: true,
              message: "Client code may only import the browser-safe lib modules; use `import type` for server types.",
            },
          ],
        },
      ],
    },
  },
]);
