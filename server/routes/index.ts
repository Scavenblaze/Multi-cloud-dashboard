import { Router } from "express";
import { authRouter } from "./auth";
import { viewsRouter } from "./views";
import { budgetsRouter } from "./budgets";
import { settingsRouter } from "./settings";
import { accountRouter, usersRouter } from "./users";
import { dataRouter } from "./data";
import { alertsRouter } from "./alerts";

/** Every API route, mounted at /api by server/app.ts. */
export const apiRouter = Router();

apiRouter.get("/health", (_req, res) => void res.json({ ok: true }));
apiRouter.use("/auth", authRouter);
apiRouter.use(viewsRouter);
apiRouter.use("/budgets", budgetsRouter);
apiRouter.use("/settings", settingsRouter);
apiRouter.use("/users", usersRouter);
apiRouter.use("/account", accountRouter);
apiRouter.use(dataRouter);
apiRouter.use(alertsRouter);
