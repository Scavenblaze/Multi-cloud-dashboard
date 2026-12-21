import { Router } from "express";
import { budgetsView, exploreView, importsView, overviewView, recommendationsView, sessionView, settingsView, spikesView, type Query } from "../views";
import { route } from "../http";

/** Read-only page data, one endpoint per page. Filters come from the query string, as in the page URL. */
export const viewsRouter = Router();

viewsRouter.get("/session", route(async (_req, res) => void res.json(await sessionView())));
viewsRouter.get("/overview", route(async (req, res) => void res.json(await overviewView(req.query as Query))));
viewsRouter.get("/explore", route(async (req, res) => void res.json(await exploreView(req.query as Query))));
viewsRouter.get("/spikes", route(async (req, res) => void res.json(await spikesView(req.query as Query))));
viewsRouter.get("/recommendations", route(async (_req, res) => void res.json(await recommendationsView())));
viewsRouter.get("/budgets", route(async (_req, res) => void res.json(await budgetsView())));
viewsRouter.get("/imports", route(async (_req, res) => void res.json(await importsView())));
viewsRouter.get("/settings", route(async (_req, res) => void res.json(await settingsView())));
