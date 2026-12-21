import { createBrowserRouter } from "react-router";
import { Layout, sessionLoader, sessionShouldRevalidate } from "./Layout";
import { ErrorPage, NotFound } from "./ErrorPage";
import { PageSkeleton } from "./components/ui";

/**
 * Every page, with the loader that fetches its data from the Express API before it renders. Pages are loaded on
 * first visit (`lazy`), so the charts library only downloads with the pages that draw charts.
 *
 * The layout route has no loader, so the frame renders immediately. The pathless "session" route under it loads
 * the signed-in user and the sidebar counts (the layout reads them with useRouteLoaderData) and shows the page
 * skeleton until the first page is ready. Errors show inside the frame, so the navigation stays usable. After a
 * change, client/actions.ts calls router.revalidate() to re-run the loaders on screen.
 */
export const router = createBrowserRouter([
  {
    path: "/",
    Component: Layout,
    ErrorBoundary: ErrorPage,
    children: [
      {
        id: "session",
        loader: sessionLoader,
        shouldRevalidate: sessionShouldRevalidate,
        HydrateFallback: PageSkeleton,
        ErrorBoundary: ErrorPage,
        children: [
          { index: true, lazy: () => import("./pages/Overview").then((m) => ({ loader: m.overviewLoader, Component: m.OverviewPage })) },
          { path: "explore", lazy: () => import("./pages/Explore").then((m) => ({ loader: m.exploreLoader, Component: m.ExplorePage })) },
          { path: "anomalies", lazy: () => import("./pages/Spikes").then((m) => ({ loader: m.spikesLoader, Component: m.SpikesPage })) },
          { path: "recommendations", lazy: () => import("./pages/Recommendations").then((m) => ({ loader: m.recommendationsLoader, Component: m.RecommendationsPage })) },
          { path: "budgets", lazy: () => import("./pages/Budgets").then((m) => ({ loader: m.budgetsLoader, Component: m.BudgetsPage })) },
          { path: "import", lazy: () => import("./pages/Import").then((m) => ({ loader: m.importLoader, Component: m.ImportPage })) },
          { path: "settings", lazy: () => import("./pages/Settings").then((m) => ({ loader: m.settingsLoader, Component: m.SettingsPage })) },
          { path: "login", lazy: () => import("./pages/Login").then((m) => ({ loader: m.loginLoader, Component: m.LoginPage })) },
          { path: "*", Component: NotFound },
        ],
      },
    ],
  },
]);
