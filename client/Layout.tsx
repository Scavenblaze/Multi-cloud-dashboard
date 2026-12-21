import { Outlet, ScrollRestoration, useLocation, useNavigation, useRouteLoaderData, type LoaderFunctionArgs, type ShouldRevalidateFunction } from "react-router";
import type { SessionView } from "@/server/views";
import { Navigation, NavShell, TopbarAccount } from "./components/Nav";
import { PageSkeleton } from "./components/ui";
import { load } from "./api";

/** Who's signed in and the sidebar counts, for the "session" route that wraps every page (see router.tsx). */
export const sessionLoader = ({ request }: LoaderFunctionArgs) => load<SessionView>("/api/session", request);

/** The counts only change when data does, so skip reloading them when you merely click a filter or another page.
 *  After a change, router.revalidate() reloads them (same URL, so the default applies). */
export const sessionShouldRevalidate: ShouldRevalidateFunction = ({ currentUrl, nextUrl, defaultShouldRevalidate }) =>
  currentUrl.href === nextUrl.href ? defaultShouldRevalidate : false;

/**
 * The frame around every page: phone top bar, sidebar (the drawer on phones) and the page. It has no loader of its
 * own, so it renders at once on first load and stays mounted from then on: the menu and theme buttons work before
 * any data arrives, and an open drawer isn't reset when it does. Until the session data is in, the sidebar shows
 * no counts or account controls.
 */
export function Layout() {
  const session = useRouteLoaderData<SessionView>("session");
  const location = useLocation();
  const navigation = useNavigation();
  // Moving to another page shows its skeleton while its data loads; filter changes keep the current page on screen.
  const changingPage = navigation.state === "loading" && navigation.location.pathname !== location.pathname;
  return (
    <NavShell account={session ? <TopbarAccount user={session.user} canSignIn={session.canSignIn} /> : null}>
      <Navigation counts={session?.counts ?? null} user={session?.user ?? null} canSignIn={session?.canSignIn ?? false} />
      <main className="main">{changingPage ? <PageSkeleton /> : <Outlet />}</main>
      <ScrollRestoration />
    </NavShell>
  );
}
