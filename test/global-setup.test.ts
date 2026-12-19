import { MongoClient } from "mongodb";

export default async function globalSetup() {
  const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
  try {
    await client.db("admin").command({ ping: 1 });
  } catch {
    throw new Error(
      `The tests need MongoDB at ${uri}. Start one with \`docker run -d -p 27017:27017 mongo:8\`, or set MONGODB_TEST_URI.`,
    );
  } finally {
    await client.close();
  }
}
