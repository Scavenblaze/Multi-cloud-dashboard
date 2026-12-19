import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    // test/ holds shared helpers (also named *.test.ts), not test suites
    include: ["lib/**/*.test.ts", "app/**/*.test.ts", "proxy.test.ts"],
    setupFiles: ["test/setup.test.ts"],
    globalSetup: ["test/global-setup.test.ts"],
    testTimeout: 20_000,
    hookTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["lib/**/*.ts", "app/actions.ts", "app/api/**/*.ts", "proxy.ts"],
      exclude: ["**/*.test.ts", "lib/types.ts"],
      reporter: ["text-summary", "text"],
    },
  },
});
