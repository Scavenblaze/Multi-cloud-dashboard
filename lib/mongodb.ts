import { MongoClient, type Db } from "mongodb";
import { attachDatabasePool } from "@vercel/functions";
import type { AlertDoc, BudgetDoc, CostRecord, ImportDoc, MetaDoc, ResourceDoc, UserDoc } from "./types";

const globalForMongo = globalThis as unknown as {
  _mongoClient?: MongoClient;
  _mongoIndexes?: Promise<void>;
};

export class MissingDatabaseError extends Error {
  constructor() {
    super("MONGODB_URI is not set. Add it to .env.local (local) or the Vercel project's environment variables.");
  }
}

export function isDbConfigured() {
  return Boolean(process.env.MONGODB_URI);
}

function getClient(): MongoClient {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new MissingDatabaseError();
  if (!globalForMongo._mongoClient) {
    const client = new MongoClient(uri, { appName: "multi-cloud-cost-dashboard", maxIdleTimeMS: 5000 });
    // lets Fluid compute release idle connections before an instance suspends
    attachDatabasePool(client);
    globalForMongo._mongoClient = client;
  }
  return globalForMongo._mongoClient;
}

/** The app database, ensuring indexes exactly once per process (cached, retried on failure). */
export async function getDb(): Promise<Db> {
  const db = getClient().db(process.env.MONGODB_DB || "cloud_costs");
  globalForMongo._mongoIndexes ??= ensureIndexes(db).catch((err) => {
    globalForMongo._mongoIndexes = undefined;
    throw err;
  });
  await globalForMongo._mongoIndexes;
  return db;
}

async function ensureIndexes(db: Db) {
  await Promise.all([
    db.collection<CostRecord>("cost_records").createIndexes([
      { key: { date: 1, provider: 1 } },
      { key: { team: 1, date: 1 } },
      { key: { provider: 1, service: 1, date: 1 } },
      { key: { resourceId: 1, date: 1 } },
    ]),
    db.collection<AlertDoc>("alerts").createIndex({ createdAt: -1 }),
    db.collection<ImportDoc>("imports").createIndex({ createdAt: -1 }),
    db.collection<UserDoc>("users").createIndex({ firstAdmin: 1 }, { unique: true, partialFilterExpression: { firstAdmin: true } }),
  ]);
}

/** Typed handles for every collection the app uses, from the shared client/pool. */
export async function collections() {
  const db = await getDb();
  return {
    costs: db.collection<CostRecord>("cost_records"),
    resources: db.collection<ResourceDoc>("resources"),
    budgets: db.collection<BudgetDoc>("budgets"),
    alerts: db.collection<AlertDoc>("alerts"),
    imports: db.collection<ImportDoc>("imports"),
    meta: db.collection<MetaDoc>("meta"),
    users: db.collection<UserDoc>("users"),
  };
}
