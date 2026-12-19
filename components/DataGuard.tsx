import Link from "next/link";
import { connection } from "next/server";
import { isDbConfigured } from "@/lib/mongodb";
import { getBounds } from "@/lib/queries";
import { getCurrentUser } from "@/lib/auth";
import { LoadSampleButton } from "./ActionButtons";

export function SetupNeeded() {
  return (
    <div className="card empty">
      <h2>Connect a database to get started</h2>
      <p>
        This dashboard stores billing data in MongoDB. Set <code>MONGODB_URI</code> in <code>.env.local</code> when running
        locally, or add the MongoDB Atlas integration to the Vercel project, then reload.
      </p>
    </div>
  );
}

export function NoData({ canLoad }: { canLoad: boolean }) {
  return (
    <div className="card empty">
      <h2>No billing data yet</h2>
      <p>
        Try it with 90 days of realistic sample spend across AWS, Google Cloud and Azure, or upload your own billing
        exports.
      </p>
      {canLoad ? (
        <div className="actions" style={{ justifyContent: "center" }}>
          <LoadSampleButton />
          <Link className="btn" href="/import">Upload exports</Link>
        </div>
      ) : (
        <p className="small faint">An admin needs to load data first.</p>
      )}
    </div>
  );
}

export async function dataGuard() {
  await connection();
  if (!isDbConfigured()) return <SetupNeeded />;
  const bounds = await getBounds();
  if (!bounds) return <NoData canLoad={(await getCurrentUser())?.role === "admin"} />;
  return null;
}
