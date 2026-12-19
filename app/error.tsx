"use client";

const OUTDATED = /Server Action .* was not found|Failed to find Server Action|ChunkLoadError|Loading (CSS )?chunk .* failed/i;

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  if (OUTDATED.test(`${error.name}: ${error.message}`)) {
    return (
      <div className="card empty">
        <h2>This page is out of date</h2>
        <p>The dashboard was updated after you opened this page. Reload to get the latest version, then try again.</p>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload page</button>
      </div>
    );
  }

  return (
    <div className="card empty">
      <h2>Something went wrong loading this page</h2>
      <p>{error.message || "Unexpected error."} If this mentions MongoDB, check that MONGODB_URI is set and the database allows connections from Vercel (Atlas: Network Access → 0.0.0.0/0).</p>
      <button className="btn btn-primary" onClick={reset}>Try again</button>
    </div>
  );
}
