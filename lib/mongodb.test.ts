import { describe, expect, it } from "vitest";
import { setupTestDb } from "@/test/db.test";
import { collections, getDb, isDbConfigured, MissingDatabaseError } from "./mongodb";

describe("without MONGODB_URI", () => {
  it("reports the database as not configured and refuses to connect", async () => {
    const saved = process.env.MONGODB_URI;
    delete process.env.MONGODB_URI;
    try {
      expect(isDbConfigured()).toBe(false);
      await expect(getDb()).rejects.toBeInstanceOf(MissingDatabaseError);
    } finally {
      if (saved) process.env.MONGODB_URI = saved;
    }
  });
});

describe("with a database", () => {
  const { dbName } = setupTestDb();

  it("connects to the configured database and creates its indexes", async () => {
    expect(isDbConfigured()).toBe(true);
    const db = await getDb();
    expect(db.databaseName).toBe(dbName);
    const names = (await db.collection("cost_records").indexes()).map((i) => Object.keys(i.key).join(","));
    expect(names).toEqual(expect.arrayContaining(["date,provider", "team,date", "provider,service,date", "resourceId,date"]));
    const users = await db.collection("users").indexes();
    expect(users.find((i) => i.key.firstAdmin)?.unique).toBe(true);
  });

  it("exposes every collection", async () => {
    const c = await collections();
    expect(Object.keys(c).sort()).toEqual(["alerts", "budgets", "costs", "imports", "meta", "resources", "users"]);
    expect(c.costs.collectionName).toBe("cost_records");
  });
});
