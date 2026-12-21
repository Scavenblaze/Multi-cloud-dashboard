import { isRouteErrorResponse, useRevalidator, useRouteError } from "react-router";

// A deploy replaced the files this tab loaded (a lazily loaded chunk is gone): reloading fixes it.
const OUTDATED = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

/** Shown in place of a page whose data or code failed to load. The sidebar stays usable. */
export function ErrorPage() {
  const error = useRouteError();
  const revalidator = useRevalidator();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />;
  const message = error instanceof Error ? error.message : isRouteErrorResponse(error) ? error.statusText : String(error);

  if (OUTDATED.test(message)) {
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
      <p>{message || "Unexpected error."} If this mentions MongoDB, check that MONGODB_URI is set and the database allows connections from Vercel (Atlas: Network Access → 0.0.0.0/0).</p>
      <button className="btn btn-primary" onClick={() => void revalidator.revalidate()}>Try again</button>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="card empty">
      <h2>Page not found</h2>
      <p>There&apos;s nothing at this address.</p>
      <a className="btn btn-primary" href="/">Go to Overview</a>
    </div>
  );
}
