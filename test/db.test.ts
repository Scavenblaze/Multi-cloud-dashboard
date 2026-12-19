import { randomUUID } from "node:crypto";
import { afterAll, beforeEach } from "vitest";
import type { MongoClient } from "mongodb";
import { collections } from "@/lib/mongodb";

export const TEST_MONGODB_URI = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";

type MongoGlobals = { _mongoClient?: MongoClient; _mongoIndexes?: Promise<void> };

function forgetClient() {
  const g = globalThis as MongoGlobals;
  delete g._mongoClient;
  delete g._mongoIndexes;
}

/**
 * Points lib/mongodb at a fresh database for this test file and drops it afterwards.
 * With `{ resetEach: true }` every collection is emptied before each test.
 */
export function setupTestDb({ resetEach = false }: { resetEach?: boolean } = {}) {
  const dbName = `cc_test_${randomUUID().slice(0, 12)}`;
  forgetClient();
  process.env.MONGODB_URI = TEST_MONGODB_URI;
  process.env.MONGODB_DB = dbName;

  if (resetEach) beforeEach(() => clearDb());

  afterAll(async () => {
    const client = (globalThis as MongoGlobals)._mongoClient;
    if (client) {
      await client.db(dbName).dropDatabase();
      await client.close();
    }
    forgetClient();
  });

  return { dbName };
}

export async function clearDb() {
  const c = await collections();
  await Promise.all(Object.values(c).map((col) => col.deleteMany({})));
}
