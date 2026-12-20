// Seeds the e2e database with sample data before the browser tests run. Must target the same
// database the webServer serves (see playwright.config.ts).
export default async function globalSetup() {
  process.env.MONGODB_URI = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
  process.env.MONGODB_DB = process.env.E2E_DB ?? "cc_e2e";
  const { loadSampleData } = await import("../lib/demo");
  await loadSampleData();
}
