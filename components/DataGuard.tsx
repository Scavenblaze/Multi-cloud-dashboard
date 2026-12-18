import Link from "next/link";
import { connection } from "next/server";
import { isDbConfigured } from "@/lib/mongodb";
import { getBounds } from "@/lib/queries";
import { LoadSampleButton } from "./ActionButtons";

export function SetupNeeded() {
  return (
    <div className="card empty">
      <h2>Connect a MongoDB database</h2>
      <p>
        Set <code>MONGODB_URI</code> in <code>.env.local</code> for local development, or in the Vercel project&apos;s
        environment variables (the MongoDB Atlas integration in the Vercel Marketplace adds it for you). Then reload this page.
      </p>
    </div>
  );
}

export function NoData() {
  return (
    <div className="card empty">
      <h2>No billing data yet</h2>
      <p>
        Load a realistic 90-day sample across AWS, Google Cloud and Azure, or upload your own billing exports on the{" "}
        <Link href="/import">Import</Link> page.
      </p>
      <div className="actions" style={{ justifyContent: "center" }}>
        <LoadSampleButton />
        <Link className="btn" href="/import">Upload CSV exports</Link>
      </div>
    </div>
  );
}

export async function dataGuard() {
  await connection();
  if (!isDbConfigured()) return <SetupNeeded />;
  const bounds = await getBounds();
  if (!bounds) return <NoData />;
  return null;
}
