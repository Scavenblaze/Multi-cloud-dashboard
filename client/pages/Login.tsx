import { redirect, useLoaderData, useSearchParams, type LoaderFunctionArgs } from "react-router";
import { safeNext } from "@/lib/nav";
import type { AuthStatusView } from "@/server/views";
import { Notice } from "../components/ui";
import { SetupAdminForm, SignInForm } from "../components/AuthForms";
import { load } from "../api";

/** Already signed in? Go straight to where you were headed. */
export async function loginLoader({ request }: LoaderFunctionArgs) {
  const status = await load<AuthStatusView>("/api/auth/status", request);
  if (status.user) throw redirect(safeNext(new URL(request.url).searchParams.get("next")));
  return status;
}

export function LoginPage() {
  const status = useLoaderData<AuthStatusView>();
  const next = useSearchParams()[0].get("next") ?? undefined;
  return (
    <div className="auth-wrap">
      {!status.db ? (
        <Notice tone="warn" title="No database connected">Set MONGODB_URI before setting up accounts.</Notice>
      ) : !status.authReady ? (
        <Notice tone="warn" title="Sign-in isn't configured">Set AUTH_SECRET (any random string of 32+ characters) in the Vercel project and redeploy.</Notice>
      ) : status.needsSetup ? (
        <section className="card auth-card">
          <h1>Set up the first admin</h1>
          <p className="muted">Admins can change settings, import data, manage budgets and add other people.</p>
          <SetupAdminForm needsCode={status.needsCode} />
        </section>
      ) : (
        <section className="card auth-card">
          <h1>Sign in</h1>
          <p className="muted">Use the account an admin created for you.</p>
          <SignInForm next={next} />
        </section>
      )}
    </div>
  );
}
