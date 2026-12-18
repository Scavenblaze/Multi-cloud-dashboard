"use client";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card empty">
      <h2>Something went wrong loading this page</h2>
      <p>{error.message || "Unexpected error."} If this mentions MongoDB, check that MONGODB_URI is set and the database allows connections from Vercel (Atlas: Network Access → 0.0.0.0/0).</p>
      <button className="btn btn-primary" onClick={reset}>Try again</button>
    </div>
  );
}
