import { Router } from "express";
import { requireAdmin } from "../../lib/auth";
import { createBudget, deleteBudget } from "../../lib/budgets";
import { getSettings, parseEmails } from "../../lib/settings";
import { PROVIDERS, type Provider } from "../../lib/types";
import { fields, HttpError, route, text } from "../http";

export const budgetsRouter = Router();

/** Adds a monthly budget for all clouds (`scope=total`), one cloud (`provider:aws`) or one team (`team:web`). */
budgetsRouter.post(
  "/",
  route(async (req, res) => {
    await requireAdmin();
    const f = fields(req);
    const name = text(f, "name").trim();
    const scope = f.get("scope") ?? "total";
    const limit = Number(f.get("monthlyLimit"));
    const emails = parseEmails(text(f, "emails"));
    if (!name) throw new HttpError(400, "Give the budget a name.");
    if (!Number.isFinite(limit) || limit <= 0) throw new HttpError(400, "Monthly limit must be a positive number.");

    let scopeType: "total" | "provider" | "team" = "total";
    let scopeValue: string | null = null;
    if (scope.startsWith("provider:")) {
      scopeType = "provider";
      scopeValue = scope.slice(9);
      if (!PROVIDERS.includes(scopeValue as Provider)) throw new HttpError(400, "Unknown provider.");
    } else if (scope.startsWith("team:")) {
      scopeType = "team";
      scopeValue = scope.slice(5).trim().toLowerCase();
      if (!scopeValue) throw new HttpError(400, "Pick a team.");
    }
    const budget = await createBudget({ name, scopeType, scopeValue, monthlyLimit: limit, thresholds: [(await getSettings()).budgetWarnAt, 1], emails });
    res.status(201).json({ ok: true, id: budget._id });
  }),
);

budgetsRouter.delete(
  "/:id",
  route(async (req, res) => {
    await requireAdmin();
    await deleteBudget(String(req.params.id));
    res.json({ ok: true });
  }),
);
