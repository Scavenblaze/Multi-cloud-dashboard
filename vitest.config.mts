import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    // test/ holds shared helpers (also named *.test.ts), not test suites
    include: ["lib/**/*.test.ts", "server/**/*.test.ts"],
    setupFiles: ["test/setup.test.ts"],
    globalSetup: ["test/global-setup.test.ts"],
    testTimeout: 20_000,
    hookTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["lib/**/*.ts", "server/**/*.ts"],
      // server/index.ts only starts Vite or the static file server and listens; e2e covers it.
      exclude: ["**/*.test.ts", "lib/types.ts", "server/index.ts"],
      reporter: ["text-summary", "text"],
    },
  },
});
