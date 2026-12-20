import { ADMIN, USER } from "./accounts";

// Seeds the e2e database with sample data and the two test accounts before the browser tests run. Must target
// the same database the webServer serves (see playwright.config.ts). Sign-in stays optional, so signed-out
// visitors can still view every page.
export default async function globalSetup() {
  process.env.MONGODB_URI = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
  process.env.MONGODB_DB = process.env.E2E_DB ?? "cc_e2e";
  const { loadSampleData } = await import("../lib/demo");
  const { createUser } = await import("../lib/auth");
  const { collections } = await import("../lib/mongodb");
  await loadSampleData();
  const { users } = await collections();
  await users.deleteMany({});
  await createUser({ email: ADMIN.email, name: ADMIN.name, role: "admin", password: ADMIN.password, firstAdmin: true });
  await createUser({ email: USER.email, name: USER.name, role: "user", password: USER.password });
}
