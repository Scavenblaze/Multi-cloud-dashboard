import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// All three profiles are Chromium-based so `npx playwright install chromium` is enough.
const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://127.0.0.1:${PORT}`;

// The app and the seed step must share one database.
const MONGODB_URI = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const MONGODB_DB = process.env.E2E_DB ?? "cc_e2e";
// Sign-in needs AUTH_SECRET. A fresh random one per run, so no secret lives in the repo.
const AUTH_SECRET = process.env.E2E_AUTH_SECRET ?? randomBytes(32).toString("hex");

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL, trace: "on-first-retry" },
  projects: [
    // Signs the test accounts in once and saves their sessions (see e2e/accounts.ts).
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, dependencies: ["setup"] },
    { name: "tablet", use: { ...devices["Galaxy Tab S4"] }, dependencies: ["setup"] },
    { name: "mobile", use: { ...devices["Pixel 5"] }, dependencies: ["setup"] },
  ],
  // Build the React client once, then serve it and the Express API in production mode against the test database.
  webServer: {
    command: "npm run build && npm start",
    url: `${baseURL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { MONGODB_URI, MONGODB_DB, AUTH_SECRET, PORT: String(PORT) },
  },
});
