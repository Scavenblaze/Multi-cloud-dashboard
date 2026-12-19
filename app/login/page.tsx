import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isDbConfigured } from "@/lib/mongodb";
import { countUsers, getCurrentUser } from "@/lib/auth";
import { authSecret } from "@/lib/session";
import { Notice } from "@/components/ui";
import { SetupAdminForm, SignInForm } from "@/components/AuthForms";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function LoginPage({ searchParams }: { searchParams: SP }) {
  return (
    <div className="auth-wrap">
      <Suspense fallback={<div className="card auth-card" aria-busy="true" />}>
        <Login searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Login({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  if (!isDbConfigured()) {
    return <Notice tone="warn" title="No database connected">Set MONGODB_URI before setting up accounts.</Notice>;
  }
  if (!authSecret()) {
    return <Notice tone="warn" title="Sign-in isn't configured">Set AUTH_SECRET (any random string of 32+ characters) in the Vercel project and redeploy.</Notice>;
  }
  const [user, users] = await Promise.all([getCurrentUser(), countUsers()]);
  if (user) redirect(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");

  if (users === 0) {
    return (
      <section className="card auth-card">
        <h1>Set up the first admin</h1>
        <p className="muted">Admins can change settings, import data, manage budgets and add other people.</p>
        <SetupAdminForm needsCode={process.env.NODE_ENV === "production" || Boolean(process.env.SETUP_CODE)} />
      </section>
    );
  }
  return (
    <section className="card auth-card">
      <h1>Sign in</h1>
      <p className="muted">Use the account an admin created for you.</p>
      <SignInForm next={next} />
    </section>
  );
}
