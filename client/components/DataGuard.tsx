import { Link } from "react-router";
import type { Guard } from "@/server/views";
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

function NoData({ canLoad }: { canLoad: boolean }) {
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
          <Link className="btn" to="/import">Upload exports</Link>
        </div>
      ) : (
        <p className="small faint">An admin needs to load data first.</p>
      )}
    </div>
  );
}

/** What a data page shows when the API says there's no database or no data yet (see server/views.ts). */
export function DataGuard({ guard }: { guard: Guard }) {
  return guard.guard === "setup" ? <SetupNeeded /> : <NoData canLoad={guard.canLoad} />;
}
